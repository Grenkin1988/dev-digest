import { reviewPullRequest, StructuredOutputError } from '@devdigest/reviewer-core';
import type { Provider, ReviewStrategy } from '@devdigest/shared';
import type { EvalRunSnapshot, EvalSuiteRunRow } from '../../db/rows.js';
import { formatSkillBlock, safeErrorSummary } from '../_shared/helpers.js';
import { runCost } from '../reviews/cost.js';
import { EVAL_TASK_LINE } from './constants.js';
import {
  aggregateRun,
  prDescriptionOf,
  runStatus,
  scoreCase,
  toResultFinding,
  type CaseOutcome,
} from './helpers.js';
import type { CaseResultWrite, EvalDeps } from './ports.js';

type SnapshotCase = EvalRunSnapshot['cases'][number];

/**
 * Executes one queued eval run in process (SPEC-03), one case after another, each as ONE
 * `reviewPullRequest` call with exactly the config frozen in the run's snapshot. Scoring is
 * mechanical (`helpers.ts`), no model is involved in it.
 *
 * Every write is conditional on the run still being queued/running (the store returns
 * `false` otherwise): if the run was swept to `failed`, or the agent (and with it the run)
 * was deleted, the executor stops quietly and writes nothing more.
 */
export class EvalRunExecutor {
  constructor(private readonly deps: EvalDeps) {}

  async execute(workspaceId: string, runId: string): Promise<void> {
    const loaded = await this.deps.store.getRun(workspaceId, runId);
    if (!loaded || (loaded.run.status !== 'queued' && loaded.run.status !== 'running')) return;
    const { run } = loaded;
    if (!(await this.deps.store.markRunning(runId, this.deps.now()))) return;

    const outcomes: CaseOutcome[] = [];
    const cases = run.snapshot.cases;
    for (let position = 0; position < cases.length; position++) {
      const { write, outcome } = await this.runCase(run, cases[position] as SnapshotCase, position);
      if (!(await this.deps.store.saveCaseResult(runId, write, position + 1))) return;
      outcomes.push(outcome);
    }

    const agg = aggregateRun(outcomes);
    const errored = outcomes.length - agg.scored;
    const finished = await this.deps.store.finishRun(runId, {
      status: runStatus(agg.scored, errored),
      recall: agg.recall,
      precision: agg.precision,
      citationAccuracy: agg.citationAccuracy,
      invalidCitations: agg.invalidCitations,
      passed: agg.passed,
      scored: agg.scored,
      costUsd: agg.costUsd,
      durationMs: agg.durationMs,
      error: null,
      finishedAt: this.deps.now(),
    });
    if (!finished) this.deps.log.info({ runId }, 'eval run no longer active; result discarded');
  }

  /** One case: review, ground, score. Never throws: a failure becomes an `error` result. */
  private async runCase(
    run: EvalSuiteRunRow,
    c: SnapshotCase,
    position: number,
  ): Promise<{ write: CaseResultWrite; outcome: CaseOutcome }> {
    const startedAt = this.deps.now().getTime();
    const mustFindTotal = c.expectedOutput.filter((i) => i.kind === 'must_find').length;
    const base = { caseId: c.id, position, caseName: c.name, expectation: c.expectedOutput };
    try {
      const llm = await this.deps.llm(run.provider as Provider);
      const skills = run.snapshot.skills.map(formatSkillBlock);
      const prDescription = prDescriptionOf(c.inputMeta);
      const out = await reviewPullRequest({
        systemPrompt: run.snapshot.systemPrompt,
        model: run.model,
        diff: this.deps.parseDiff(c.inputDiff),
        llm,
        strategy: run.snapshot.strategy as ReviewStrategy,
        task: EVAL_TASK_LINE,
        ...(skills.length > 0 ? { skills } : {}),
        ...(prDescription ? { prDescription } : {}),
      });
      const kept = out.review.findings;
      const score = scoreCase(c.expectedOutput, kept, out.dropped.length);
      const costUsd = runCost(
        { model: run.model, tokensIn: out.tokensIn, tokensOut: out.tokensOut, costUsd: out.costUsd },
        this.deps.estimate,
      );
      const durationMs = this.deps.now().getTime() - startedAt;
      return {
        write: {
          ...base,
          status: score.status,
          kept: kept.map(toResultFinding),
          dropped: out.dropped.map((d) => ({ finding: toResultFinding(d.finding), reason: d.reason })),
          matches: score.matches,
          tokensIn: out.tokensIn,
          tokensOut: out.tokensOut,
          costUsd,
          durationMs,
          error: null,
        },
        outcome: { ...score, costUsd, durationMs },
      };
    } catch (err) {
      // A structured-output failure still paid for every attempt: keep its spend (AC-20).
      const spent = err instanceof StructuredOutputError ? err : null;
      const tokensIn = spent?.tokensIn ?? 0;
      const tokensOut = spent?.tokensOut ?? 0;
      const costUsd = spent
        ? (spent.costUsd ??
          runCost({ model: run.model, tokensIn, tokensOut, costUsd: null }, this.deps.estimate))
        : null;
      const durationMs = this.deps.now().getTime() - startedAt;
      this.deps.log.warn({ runId: run.id, position }, `eval case failed: ${safeErrorSummary(err)}`);
      return {
        write: {
          ...base,
          status: 'error',
          kept: [],
          dropped: [],
          matches: [],
          tokensIn,
          tokensOut,
          costUsd,
          durationMs,
          error: safeErrorSummary(err),
        },
        outcome: { status: 'error', mustFindTotal, mustFindMatched: 0, kept: 0, dropped: 0, costUsd, durationMs },
      };
    }
  }
}
