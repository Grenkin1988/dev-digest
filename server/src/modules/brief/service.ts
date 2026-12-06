import type { BriefMissing, PrBriefResponse, RepoRef } from '@devdigest/shared';
import { PrBriefRecord } from '@devdigest/shared';
import {
  BriefOutputError,
  fitBriefPrompt,
  generateBrief,
  groundBrief,
  type BriefPromptInput,
} from '@devdigest/reviewer-core';
import { ConfigError, ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { ISSUE_BODY_MAX_CHARS, BODY_MAX_CHARS, SOURCE_TIMEOUT_MS, TITLE_MAX_CHARS } from '../_shared/constants.js';
import {
  capText,
  estimateTokens,
  extractReferences,
  isStale,
  issueDisplayRef,
  issueFailureReason,
  safeErrorSummary,
} from '../_shared/helpers.js';
import {
  BRIEF_BUDGET_TOKENS,
  BRIEF_MAX_OUTPUT_TOKENS,
  LOG_MSG_GENERATED,
  MAX_BLAST_CALLERS,
  MAX_BLAST_CALLERS_PER_SYMBOL,
} from './constants.js';
import type { BriefDeps, BriefPullRef } from './deps.js';
import {
  blastFileSet,
  briefLogFields,
  capBlastCallers,
  changedFileRanges,
  issueMissing,
  prepareBriefFiles,
  renderIntentInput,
  toBriefInputs,
  type BriefBlastFacts,
} from './helpers.js';

const MODEL_CALL_FAILED = 'Brief model call failed';

/** Reject after `ms`; the underlying work is abandoned (its result is ignored). */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * PR brief application service. `get` is a Postgres-only read. `generate` gathers
 * pre-computed facts, fits them into the token budget, makes exactly one model
 * request, checks every path and line against the diff and replaces the stored
 * brief. A per-PR single-flight stops two clicks from paying twice.
 */
export class BriefService {
  private readonly inflight = new Map<string, Promise<PrBriefResponse>>();

  constructor(private readonly deps: BriefDeps) {}

  /** Stored brief + current head + staleness. Postgres only: no LLM, GitHub or git call. */
  async get(workspaceId: string, prId: string): Promise<PrBriefResponse> {
    const pull = await this.requirePull(workspaceId, prId);
    const record = (await this.deps.repo.getForPull(prId)) ?? null;
    return {
      brief: record,
      current_head_sha: pull.headSha,
      stale: record ? isStale(record.head_sha, pull.headSha) : false,
    };
  }

  /** Generate now (explicit user action). Joins an in-flight generation of the same PR. */
  async generate(workspaceId: string, prId: string): Promise<PrBriefResponse> {
    const pull = await this.requirePull(workspaceId, prId);
    const running = this.inflight.get(pull.id);
    if (running) return running;
    const p = this.doGenerate(workspaceId, pull).finally(() => this.inflight.delete(pull.id));
    this.inflight.set(pull.id, p);
    return p;
  }

  // ---- internals ------------------------------------------------------------

  private async requirePull(workspaceId: string, prId: string): Promise<BriefPullRef> {
    const pull = await this.deps.getPullRef(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  private async doGenerate(workspaceId: string, pull: BriefPullRef): Promise<PrBriefResponse> {
    const started = this.deps.now();

    // Model first: a missing key must fail before any source is read (AC-24).
    const choice = await this.deps.model(workspaceId);
    const llm = await this.deps.llm(choice.provider);

    const detail = await this.deps.pullDetail(workspaceId, pull.id);
    const headSha = detail.head_sha;
    const repoRef: RepoRef = { owner: pull.repo.owner, name: pull.repo.name };
    const missing: BriefMissing[] = [];

    const title = capText(detail.title, TITLE_MAX_CHARS).text;
    const body = detail.body ? capText(detail.body, BODY_MAX_CHARS).text : undefined;
    const input: BriefPromptInput = { title, issues: [], docs: [], files: [] };
    if (body && body.trim().length > 0) input.body = body;

    // Intent: stored only, never derived. A stale one is still used (Q6).
    const intent = await this.deps.storedIntent(pull.id);
    if (intent) input.intent = renderIntentInput(intent, headSha);
    else missing.push({ input: 'intent', reason: 'not_derived' });

    // Blast radius: the FULL answer is kept for validation (SI4); the prompt gets a capped copy.
    let blast: BriefBlastFacts | undefined;
    try {
      blast = await this.deps.blast(workspaceId, pull.id);
      if (blast.degraded) {
        missing.push({ input: 'blast', reason: blast.reason ?? 'no_data' });
      }
    } catch {
      missing.push({ input: 'blast', reason: 'no_data' });
    }
    if (blast) input.blast = capBlastCallers(blast, MAX_BLAST_CALLERS, MAX_BLAST_CALLERS_PER_SYMBOL);

    // Smart diff: roles and finding lines; without it the files are sent ungrouped.
    let smartDiff: Awaited<ReturnType<BriefDeps['smartDiff']>> | undefined;
    try {
      smartDiff = await this.deps.smartDiff(workspaceId, pull.id);
    } catch {
      smartDiff = undefined;
    }
    const prepared = prepareBriefFiles(detail.files, smartDiff);
    input.files = prepared.files;
    input.moreFiles = prepared.moreFiles;

    // Issues: same repo only, max 3, capped (AC-19, AC-20).
    const refs = extractReferences(detail.title, detail.body, repoRef, pull.number);
    missing.push(...issueMissing(refs.missing));
    await this.fetchIssues(refs.issues, repoRef, input, missing);

    // Docs attached to enabled agents and skills, read at the PR base (AC-18).
    try {
      input.docs = await this.deps.docs({
        workspaceId,
        repoId: pull.repo.id,
        baseRef: `origin/${detail.base}`,
      });
    } catch {
      missing.push({ input: 'docs', reason: 'no_clone' });
    }

    const fit = fitBriefPrompt(input, BRIEF_BUDGET_TOKENS, estimateTokens);
    if (!fit.fits) throw new ValidationError('Brief inputs exceed the token budget');

    let gen: Awaited<ReturnType<typeof generateBrief>>;
    try {
      gen = await generateBrief({
        llm,
        model: choice.model,
        messages: fit.messages,
        maxTokens: BRIEF_MAX_OUTPUT_TOKENS,
        sessionId: `brief:${pull.id}`,
      });
    } catch (err) {
      throw this.modelFailure(pull.id, err);
    }

    let grounded: ReturnType<typeof groundBrief>;
    try {
      grounded = groundBrief(gen.output, {
        changedFiles: changedFileRanges(detail.files),
        blastFiles: blast ? blastFileSet(blast) : new Set<string>(),
      });
    } catch (err) {
      throw this.modelFailure(pull.id, err);
    }

    const inputs = toBriefInputs(fit.inputs);
    let record: PrBriefRecord;
    try {
      record = PrBriefRecord.parse({
        summary: grounded.summary,
        risks: grounded.risks,
        review_focus: grounded.review_focus,
        head_sha: headSha,
        generated_at: new Date(this.deps.now()).toISOString(),
        provider: choice.provider,
        model: choice.model,
        tokens_in: gen.tokensIn,
        tokens_out: gen.tokensOut,
        cost_usd: gen.costUsd,
        inputs,
        missing,
        dropped: grounded.dropped,
      });
    } catch (err) {
      throw this.modelFailure(pull.id, err);
    }

    await this.deps.repo.upsert(pull.id, record);

    this.deps.log.info(
      briefLogFields({
        prId: pull.id,
        headSha,
        provider: choice.provider,
        model: choice.model,
        tokensIn: record.tokens_in,
        tokensOut: record.tokens_out,
        costUsd: record.cost_usd,
        tokensEst: fit.tokensEst,
        inputs,
        missing,
        dropped: grounded.dropped,
        attempts: gen.attempts,
        durationMs: this.deps.now() - started,
      }),
      LOG_MSG_GENERATED,
    );
    return { brief: record, current_head_sha: headSha, stale: false };
  }

  /**
   * Provider and schema errors can quote model output (the OpenAI adapter puts the raw
   * reply in `details`), so anything but a `ConfigError` becomes a fixed message with no
   * details; only a short summary is logged (AC-8).
   */
  private modelFailure(prId: string, err: unknown): Error {
    if (err instanceof ConfigError) return err;
    this.deps.log.warn(
      { prId, err: err instanceof BriefOutputError ? 'empty summary' : safeErrorSummary(err) },
      'brief: model call failed',
    );
    return new ExternalServiceError(MODEL_CALL_FAILED);
  }

  private async fetchIssues(
    refs: ReturnType<typeof extractReferences>['issues'],
    repoRef: RepoRef,
    input: BriefPromptInput,
    missing: BriefMissing[],
  ): Promise<void> {
    if (refs.length === 0) return;
    let gh: Awaited<ReturnType<BriefDeps['github']>>;
    try {
      gh = await this.deps.github();
    } catch {
      for (const r of refs) missing.push({ input: 'issue', ref: issueDisplayRef(r, repoRef), reason: 'no_token' });
      return;
    }
    for (const r of refs) {
      const display = issueDisplayRef(r, repoRef);
      try {
        const issue = await withTimeout(
          gh.getIssue({ owner: r.owner, name: r.name }, r.number),
          SOURCE_TIMEOUT_MS,
        );
        input.issues.push({
          ref: display,
          title: capText(issue.title, TITLE_MAX_CHARS).text,
          body: capText(issue.body ?? '', ISSUE_BODY_MAX_CHARS).text,
        });
      } catch (err) {
        missing.push({ input: 'issue', ref: display, reason: issueFailureReason(err) });
      }
    }
  }
}
