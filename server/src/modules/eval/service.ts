import {
  EvalCaseSave,
  EvalRunStart,
  type EvalCaseDraft,
  type EvalCaseDto,
  type EvalCaseDeleteResponse,
  type EvalCaseListItem,
  type EvalExpectationItem,
  type EvalRunStartResponse,
  type EvalSuiteRun,
  type EvalSuiteRunDetail,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { AGENT_OWNER, MAX_CASES_PER_RUN } from './constants.js';
import {
  coversFinding,
  draftName,
  interruptCutoff,
  issueFields,
  toCaseDto,
  toRunDetailDto,
  toRunDto,
  toSnapshotSkill,
  uncitableItems,
  wrapFilePatch,
} from './helpers.js';
import type { CaseWrite, EvalDeps, OwnerRef } from './ports.js';
import { EvalRunExecutor } from './run-executor.js';

const BODY_DRAFT_MAX = 20 * 1024;
const TITLE_DRAFT_MAX = 500;

const agentOwner = (agentId: string): OwnerRef => ({ kind: AGENT_OWNER, id: agentId });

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

  async listCases(workspaceId: string, agentId: string): Promise<EvalCaseListItem[]> {
    await this.requireAgent(workspaceId, agentId);
    const rows = await this.deps.store.listCases(workspaceId, agentOwner(agentId));
    return rows.map((r) => ({
      ...toCaseDto(r.case),
      last_result: r.lastResult
        ? {
            status: r.lastResult.status,
            expected_count: r.lastResult.expectedCount,
            got_count: r.lastResult.gotCount,
          }
        : null,
    }));
  }

  async getCase(workspaceId: string, caseId: string): Promise<EvalCaseDto> {
    const row = await this.deps.store.getCase(workspaceId, caseId);
    if (!row) throw new NotFoundError('Eval case not found');
    return toCaseDto(row);
  }

  async createCase(workspaceId: string, agentId: string, body: unknown): Promise<EvalCaseDto> {
    await this.requireAgent(workspaceId, agentId);
    const data = this.validateCase(body);
    const res = await this.deps.store.createCase(workspaceId, agentOwner(agentId), data);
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

  /** Snapshot the agent and all its cases, queue a full run and execute it in process. */
  async startRun(workspaceId: string, agentId: string, body: unknown): Promise<EvalRunStartResponse> {
    const parsedBody = EvalRunStart.safeParse(body ?? {});
    if (!parsedBody.success) {
      throw new AppError('invalid_input', 'A full run takes no body fields', 400, {
        fields: issueFields(parsedBody.error.issues),
      });
    }
    const agent = await this.requireAgent(workspaceId, agentId);
    const owner = agentOwner(agentId);
    await this.sweep(workspaceId, owner);

    const snapshot = await this.deps.store.snapshotOwner(workspaceId, owner);
    if (snapshot.cases.length === 0) throw new AppError('invalid_input', 'No eval cases', 400);
    if (snapshot.cases.length > MAX_CASES_PER_RUN) {
      throw new AppError(
        'invalid_input',
        `A run is limited to ${MAX_CASES_PER_RUN} cases; this agent has ${snapshot.cases.length}`,
        400,
        { limit: MAX_CASES_PER_RUN },
      );
    }

    const skills = (await this.deps.enabledSkills(agentId)).map(toSnapshotSkill);
    const strategy = agent.strategy ?? this.deps.defaultStrategy;
    const inserted = await this.deps.store.insertRun({
      workspaceId,
      owner,
      datasetVersion: snapshot.datasetVersion,
      agentVersion: agent.version,
      skillVersions: skills.map((s) => ({ skill_id: s.id, version: s.version })),
      provider: agent.provider,
      model: agent.model,
      strategy,
      total: snapshot.cases.length,
      snapshot: {
        systemPrompt: agent.systemPrompt,
        strategy,
        skills,
        cases: snapshot.cases.map((c) => ({
          id: c.id,
          name: c.name,
          inputDiff: c.inputDiff ?? '',
          inputMeta: c.inputMeta ?? {},
          expectedOutput: c.expectedOutput ?? [],
        })),
      },
    });
    if ('activeRunId' in inserted) {
      throw new AppError('conflict', 'A run is already in progress for this agent', 409, {
        active_run_id: inserted.activeRunId,
      });
    }

    const { runId } = inserted;
    this.deps.schedule(() => this.executor.execute(workspaceId, runId));
    return { run_id: runId, status: 'queued' };
  }

  async listRuns(workspaceId: string, agentId: string): Promise<EvalSuiteRun[]> {
    await this.requireAgent(workspaceId, agentId);
    const owner = agentOwner(agentId);
    await this.sweep(workspaceId, owner);
    const rows = await this.deps.store.listRuns(workspaceId, owner);
    return rows.map(toRunDto);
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
