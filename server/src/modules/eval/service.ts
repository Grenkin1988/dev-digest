import {
  EvalCaseSave,
  EvalRunStart,
  EvalSkillRunStart,
  type EvalAgentDashboard,
  type EvalCaseDraft,
  type EvalCaseDto,
  type EvalCaseDeleteResponse,
  type EvalCaseListItem,
  type EvalExpectationItem,
  type EvalOverview,
  type EvalRunAllResponse,
  type EvalRunScope,
  type EvalRunStartResponse,
  type EvalSuiteRun,
  type EvalSuiteRunDetail,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { AgentRow, EvalRunSnapshot } from '../../db/rows.js';
import { AGENT_OWNER, DAY_MS, MAX_CASES_PER_RUN, RECENT_RUNS } from './constants.js';
import { datasetChanges, dropAlerts, latestAndPrevious, overviewCard, parseRange, trendPoints } from './dashboard.js';
import {
  coversFinding,
  draftName,
  interruptCutoff,
  issueFields,
  toCaseDto,
  toRunDetailDto,
  toRunDto,
  toSnapshotSkill,
  type SnapshotSkill,
  uncitableItems,
  wrapFilePatch,
} from './helpers.js';
import type { CaseWrite, EvalDeps, OwnerRef } from './ports.js';
import { EvalRunExecutor } from './run-executor.js';

const BODY_DRAFT_MAX = 20 * 1024;
const TITLE_DRAFT_MAX = 500;

const agentOwner = (agentId: string): OwnerRef => ({ kind: AGENT_OWNER, id: agentId });

/** What a run freezes about the config it executes with (agent runs: the agent; skill runs: the host). */
interface RunConfig {
  agentVersion: number;
  provider: string;
  model: string;
  strategy: string;
  systemPrompt: string;
  skills: SnapshotSkill[];
  /** Skill runs only: who hosted the skill and the versions in play. */
  skillRun?: Pick<EvalRunSnapshot, 'hostAgentId' | 'hostAgentVersion' | 'skillId' | 'skillVersion'>;
}

type QueueResult =
  | { status: 'queued'; runId: string }
  | { status: 'active'; activeRunId: string }
  | { status: 'no_cases' }
  | { status: 'too_many'; count: number }
  | { status: 'bad_case' };

/**
 * Eval pipeline use cases (SPEC-03): case CRUD, drafting a case from a finding, and
 * snapshotting + queueing a run. Request bodies arrive as `unknown` and are validated
 * here with the strict contract schemas, so every failure is a 400 (a route-level zod
 * failure would be 422). Execution itself lives in `EvalRunExecutor`.
 */
export class EvalService {
  private readonly executor: EvalRunExecutor;

  constructor(private readonly deps: EvalDeps) {
    this.executor = new EvalRunExecutor(deps);
  }

  // ---- finding → draft ---------------------------------------------------------

  /** A pre-filled case for the modal. Persists nothing. */
  async draftFromFinding(workspaceId: string, findingId: string): Promise<EvalCaseDraft> {
    const src = await this.deps.findingSource(workspaceId, findingId);
    if (!src || src.workspaceId !== workspaceId) throw new NotFoundError('Finding not found');
    const { finding } = src;
    if (finding.state === 'open') {
      throw new AppError('invalid_input', 'Accept or dismiss the finding first', 400);
    }

    const start = Math.max(1, finding.startLine);
    const end = Math.max(start, finding.endLine);
    const item: EvalExpectationItem = {
      kind: finding.state === 'accepted' ? 'must_find' : 'must_not_flag',
      file: finding.file,
      start_line: start,
      end_line: end,
      severity: finding.severity,
      category: finding.category,
      title: finding.title,
    };

    const patch = src.files.find((f) => f.path === finding.file)?.patch ?? null;
    let inputDiff: string | null = null;
    let notice: EvalCaseDraft['diff_notice'] = 'no_patch';
    if (patch) {
      inputDiff = wrapFilePatch(finding.file, patch);
      const covered = coversFinding(this.deps.parseDiff(inputDiff), finding.file, start, end);
      notice = covered ? null : 'lines_not_covered';
    }

    const agentKnown = src.agentId ? await this.deps.getAgent(workspaceId, src.agentId) : undefined;
    const existing = await this.deps.store.findCaseBySourceFinding(workspaceId, findingId);
    return {
      name: draftName(finding.title),
      input_diff: inputDiff,
      diff_notice: notice,
      input_meta: {
        title: src.pull.title.slice(0, TITLE_DRAFT_MAX),
        ...(src.pull.body ? { body: src.pull.body.slice(0, BODY_DRAFT_MAX) } : {}),
      },
      expected_output: [item],
      owner_agent_id: agentKnown ? agentKnown.id : null,
      existing_case_id: existing?.id ?? null,
      source_finding_id: findingId,
    };
  }

  // ---- cases -------------------------------------------------------------------

  async listCases(workspaceId: string, owner: OwnerRef): Promise<EvalCaseListItem[]> {
    await this.requireOwner(workspaceId, owner);
    const rows = await this.deps.store.listCases(workspaceId, owner);
    return rows.map((r) => ({
      ...toCaseDto(r.case),
      last_result: r.lastResult
        ? {
            status: r.lastResult.status,
            expected_count: r.lastResult.expectedCount,
            got_count: r.lastResult.gotCount,
            duration_ms: r.lastResult.durationMs,
            cost_usd: r.lastResult.costUsd,
          }
        : null,
    }));
  }

  async getCase(workspaceId: string, caseId: string): Promise<EvalCaseDto> {
    const row = await this.deps.store.getCase(workspaceId, caseId);
    if (!row) throw new NotFoundError('Eval case not found');
    return toCaseDto(row);
  }

  async createCase(workspaceId: string, owner: OwnerRef, body: unknown): Promise<EvalCaseDto> {
    await this.requireOwner(workspaceId, owner);
    const data = this.validateCase(body);
    const res = await this.deps.store.createCase(workspaceId, owner, data);
    if (res.status === 'name_conflict') throw nameConflict();
    if (res.status === 'not_found') throw new NotFoundError('Eval case not found');
    return toCaseDto(res.case);
  }

  async updateCase(workspaceId: string, caseId: string, body: unknown): Promise<EvalCaseDto> {
    const data = this.validateCase(body);
    // The source finding is set at creation only (AC-12).
    const res = await this.deps.store.updateCase(workspaceId, caseId, { ...data, sourceFindingId: undefined });
    if (res.status === 'name_conflict') throw nameConflict();
    if (res.status === 'not_found') throw new NotFoundError('Eval case not found');
    return toCaseDto(res.case);
  }

  async deleteCase(workspaceId: string, caseId: string): Promise<EvalCaseDeleteResponse> {
    const deleted = await this.deps.store.deleteCase(workspaceId, caseId);
    if (!deleted) throw new NotFoundError('Eval case not found');
    return { ok: true };
  }

  // ---- runs --------------------------------------------------------------------

  /**
   * Snapshot the owner's config and its cases (all of them, or just `case_id`), queue a run and
   * execute it in process. A skill run executes under a host agent's prompt and model.
   */
  async startRun(workspaceId: string, owner: OwnerRef, body: unknown): Promise<EvalRunStartResponse> {
    const { config, caseId } =
      owner.kind === 'skill'
        ? await this.skillRunConfig(workspaceId, owner.id, body)
        : await this.agentRunConfig(workspaceId, owner.id, body);
    await this.sweep(workspaceId, owner);

    const queued = await this.queueRun(workspaceId, owner, config, caseId);
    switch (queued.status) {
      case 'queued':
        break;
      case 'active':
        throw new AppError('conflict', `A run is already in progress for this ${owner.kind}`, 409, {
          active_run_id: queued.activeRunId,
        });
      case 'no_cases':
        throw new AppError('invalid_input', 'No eval cases', 400);
      case 'too_many':
        throw new AppError(
          'invalid_input',
          `A run is limited to ${MAX_CASES_PER_RUN} cases; this ${owner.kind} has ${queued.count}`,
          400,
          { limit: MAX_CASES_PER_RUN },
        );
      case 'bad_case':
        throw new AppError('invalid_input', 'The case does not belong to this owner', 400, {
          fields: { case_id: ['Not a case of this owner'] },
        });
    }

    const { runId } = queued;
    this.deps.schedule(() => this.executor.execute(workspaceId, runId));
    return { run_id: runId, status: 'queued' };
  }

  async listRuns(workspaceId: string, owner: OwnerRef): Promise<EvalSuiteRun[]> {
    await this.requireOwner(workspaceId, owner);
    await this.sweep(workspaceId, owner);
    const rows = await this.deps.store.listRuns(workspaceId, owner);
    return rows.map(toRunDto);
  }

  // ---- overview, dashboard, run-all (SPEC-04) ------------------------------------

  /** One card per agent with cases, plus the newest agent-owned runs of both scopes. */
  async overview(workspaceId: string): Promise<EvalOverview> {
    await this.sweepAll(workspaceId);
    const [agents, counts, counted, recent] = await Promise.all([
      this.deps.listAgents(workspaceId),
      this.deps.store.countCasesByOwner(workspaceId, AGENT_OWNER),
      this.deps.store.listCountedRunsByKind(workspaceId, AGENT_OWNER),
      this.deps.store.listRecentRunsByKind(workspaceId, AGENT_OWNER, RECENT_RUNS),
    ]);
    const byAgent = new Map<string, ReturnType<typeof toRunDto>[]>();
    for (const row of counted) {
      const list = byAgent.get(row.ownerId) ?? [];
      list.push(toRunDto(row));
      byAgent.set(row.ownerId, list);
    }
    const names = new Map(agents.map((a) => [a.id, a.name]));
    return {
      cards: agents.filter((a) => (counts.get(a.id) ?? 0) > 0).map((a) => overviewCard(a, byAgent.get(a.id) ?? [])),
      recent_runs: recent.map((r) => ({ ...toRunDto(r), agent_name: names.get(r.ownerId) ?? 'Unknown agent' })),
    };
  }

  /** Tiles, trend, dataset changes and drop alerts of one agent for the last `days` days. */
  async dashboard(workspaceId: string, agentId: string, query: unknown): Promise<EvalAgentDashboard> {
    const range = parseRange(query);
    if (!range.ok) {
      throw new AppError('invalid_input', 'days must be a whole number from 1 to 365', 400, {
        fields: issueFields(range.issues),
      });
    }
    await this.requireAgent(workspaceId, agentId);
    const owner = agentOwner(agentId);
    await this.sweep(workspaceId, owner);
    const runs = (await this.deps.store.listCountedRuns(workspaceId, owner)).map(toRunDto);
    const since = new Date(this.deps.now().getTime() - range.days * DAY_MS);
    const trend = trendPoints(runs, since);
    return {
      agent_id: agentId,
      days: range.days,
      ...latestAndPrevious(runs),
      trend,
      dataset_changes: datasetChanges(trend),
      alerts: dropAlerts(runs),
    };
  }

  /**
   * One full run for every enabled agent that has 1 to 50 cases and no active run. Every run
   * is queued first and only then scheduled, so they all execute concurrently (AC-44).
   */
  async runAll(workspaceId: string): Promise<EvalRunAllResponse> {
    await this.sweepAll(workspaceId);
    const [agents, counts] = await Promise.all([
      this.deps.listAgents(workspaceId),
      this.deps.store.countCasesByOwner(workspaceId, AGENT_OWNER),
    ]);
    const started: EvalRunAllResponse['started'] = [];
    const skipped: EvalRunAllResponse['skipped'] = [];
    const skip = (a: AgentRow, reason: EvalRunAllResponse['skipped'][number]['reason']) =>
      skipped.push({ agent_id: a.id, agent_name: a.name, reason });

    for (const agent of agents) {
      const count = counts.get(agent.id) ?? 0;
      if (!agent.enabled) skip(agent, 'disabled');
      else if (count === 0) skip(agent, 'no_cases');
      else if (count > MAX_CASES_PER_RUN) skip(agent, 'too_many_cases');
      else {
        const queued = await this.queueRun(workspaceId, agentOwner(agent.id), await this.agentConfig(agent));
        if (queued.status === 'queued') started.push({ agent_id: agent.id, run_id: queued.runId });
        else if (queued.status === 'active') skip(agent, 'active_run');
        else skip(agent, queued.status === 'too_many' ? 'too_many_cases' : 'no_cases');
      }
    }
    for (const { run_id } of started) this.deps.schedule(() => this.executor.execute(workspaceId, run_id));
    return { started, skipped };
  }

  async getRun(workspaceId: string, runId: string): Promise<EvalSuiteRunDetail> {
    let loaded = await this.deps.store.getRun(workspaceId, runId);
    if (!loaded) throw new NotFoundError('Eval run not found');
    if (loaded.run.status === 'queued' || loaded.run.status === 'running') {
      const swept = await this.sweep(workspaceId, { kind: loaded.run.ownerKind, id: loaded.run.ownerId });
      if (swept > 0) loaded = (await this.deps.store.getRun(workspaceId, runId)) ?? loaded;
    }
    return toRunDetailDto(loaded.run, loaded.results);
  }

  // ---- internals ---------------------------------------------------------------

  private async requireAgent(workspaceId: string, agentId: string) {
    const agent = await this.deps.getAgent(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  private async requireSkill(workspaceId: string, skillId: string) {
    const skill = await this.deps.getSkill(workspaceId, skillId);
    if (!skill) throw new NotFoundError('Skill not found');
    return skill;
  }

  /** The owner must exist in the workspace (404). */
  private async requireOwner(workspaceId: string, owner: OwnerRef): Promise<void> {
    if (owner.kind === 'skill') await this.requireSkill(workspaceId, owner.id);
    else await this.requireAgent(workspaceId, owner.id);
  }

  /** The frozen config of an agent run: the agent itself and its enabled linked skills. */
  private async agentConfig(agent: AgentRow): Promise<RunConfig> {
    return {
      agentVersion: agent.version,
      provider: agent.provider,
      model: agent.model,
      strategy: agent.strategy ?? this.deps.defaultStrategy,
      systemPrompt: agent.systemPrompt,
      skills: (await this.deps.enabledSkills(agent.id)).map(toSnapshotSkill),
    };
  }

  private async agentRunConfig(workspaceId: string, agentId: string, body: unknown) {
    const parsed = EvalRunStart.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError('invalid_input', 'Invalid run request', 400, { fields: issueFields(parsed.error.issues) });
    }
    const agent = await this.requireAgent(workspaceId, agentId);
    return { config: await this.agentConfig(agent), caseId: parsed.data.case_id };
  }

  /** A skill run needs a host agent (400 when missing, 404 when unknown); enabled flags don't matter (AC-68). */
  private async skillRunConfig(workspaceId: string, skillId: string, body: unknown) {
    const parsed = EvalSkillRunStart.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError('invalid_input', 'A skill run needs a host agent', 400, {
        fields: issueFields(parsed.error.issues),
      });
    }
    const skill = await this.requireSkill(workspaceId, skillId);
    const host = await this.requireAgent(workspaceId, parsed.data.host_agent_id);
    const config: RunConfig = {
      agentVersion: host.version,
      provider: host.provider,
      model: host.model,
      strategy: host.strategy ?? this.deps.defaultStrategy,
      systemPrompt: host.systemPrompt,
      skills: [toSnapshotSkill(skill)],
      skillRun: {
        hostAgentId: host.id,
        hostAgentVersion: host.version,
        skillId: skill.id,
        skillVersion: skill.version,
      },
    };
    return { config, caseId: parsed.data.case_id };
  }

  /** Snapshot the owner's cases and insert a queued run; the caller schedules execution. */
  private async queueRun(
    workspaceId: string,
    owner: OwnerRef,
    config: RunConfig,
    caseId?: string,
  ): Promise<QueueResult> {
    const snapshot = await this.deps.store.snapshotOwner(workspaceId, owner);
    let cases = snapshot.cases;
    let scope: EvalRunScope = 'full';
    if (caseId !== undefined) {
      const chosen = cases.find((c) => c.id === caseId);
      if (!chosen) return { status: 'bad_case' };
      cases = [chosen];
      scope = 'single_case';
    } else if (cases.length === 0) {
      return { status: 'no_cases' };
    } else if (cases.length > MAX_CASES_PER_RUN) {
      return { status: 'too_many', count: cases.length };
    }

    const inserted = await this.deps.store.insertRun({
      workspaceId,
      owner,
      scope,
      datasetVersion: snapshot.datasetVersion,
      agentVersion: config.agentVersion,
      skillVersions: config.skills.map((s) => ({ skill_id: s.id, version: s.version })),
      provider: config.provider,
      model: config.model,
      strategy: config.strategy,
      total: cases.length,
      snapshot: {
        systemPrompt: config.systemPrompt,
        strategy: config.strategy,
        skills: config.skills,
        cases: cases.map((c) => ({
          id: c.id,
          name: c.name,
          inputDiff: c.inputDiff ?? '',
          inputMeta: c.inputMeta ?? {},
          expectedOutput: c.expectedOutput ?? [],
        })),
        ...(config.skillRun ?? {}),
      },
    });
    if ('activeRunId' in inserted) return { status: 'active', activeRunId: inserted.activeRunId };
    return { status: 'queued', runId: inserted.runId };
  }

  /** Sweep every owner's interrupted runs in the workspace (overview, run-all). */
  private sweepAll(workspaceId: string): Promise<number> {
    const now = this.deps.now();
    return this.deps.store.sweepInterruptedAll(workspaceId, interruptCutoff(now), now);
  }

  /** Persist runs that stayed active past the limit as failed "interrupted" (AC-24). */
  private sweep(workspaceId: string, owner: OwnerRef): Promise<number> {
    const now = this.deps.now();
    return this.deps.store.sweepInterrupted(workspaceId, owner, interruptCutoff(now), now);
  }

  /** Strict contract check + diff parse + citability (AC-7); every failure is a 400. */
  private validateCase(body: unknown): CaseWrite {
    const parsed = EvalCaseSave.safeParse(body);
    if (!parsed.success) {
      throw new AppError('invalid_input', 'Invalid eval case', 400, { fields: issueFields(parsed.error.issues) });
    }
    const input = parsed.data;
    const diff = this.deps.parseDiff(input.input_diff);
    if (diff.files.length === 0) {
      throw new AppError('invalid_input', 'The diff is not a unified diff with at least one file', 400, {
        fields: { input_diff: ['Not a unified diff'] },
      });
    }
    const bad = uncitableItems(input.expected_output, diff);
    if (bad.length > 0) {
      throw new AppError(
        'invalid_input',
        'An expectation item cannot be matched in the case diff',
        400,
        { fields: { expected_output: bad } },
      );
    }
    return {
      name: input.name,
      inputDiff: input.input_diff,
      inputMeta: input.input_meta ?? {},
      expectedOutput: input.expected_output,
      notes: input.notes ?? null,
      sourceFindingId: input.source_finding_id ?? null,
    };
  }
}

function nameConflict(): AppError {
  return new AppError('conflict', 'A case with this name already exists for this agent', 409, { field: 'name' });
}
