import { and, asc, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { EvalCaseResultRow, EvalCaseRow, EvalSuiteRunRow } from '../../db/rows.js';
import { INTERRUPTED_ERROR } from './constants.js';
import type {
  CaseListRow,
  CaseResultWrite,
  CaseWrite,
  CaseWriteResult,
  EvalStore,
  InsertRunResult,
  NewRun,
  OwnerRef,
  OwnerSnapshot,
  RunFinish,
  RunWithResults,
} from './ports.js';

const ACTIVE = ['queued', 'running'] as const;
/** A counted run: a finished full run (SPEC-04 AC-56). */
const COUNTED = and(eq(t.evalSuiteRuns.scope, 'full'), inArray(t.evalSuiteRuns.status, ['done', 'partial']));
const NAME_INDEX = 'eval_cases_owner_name_uq';
const ACTIVE_INDEX = 'eval_suite_runs_active_uq';

/** `constraint_name` of a Postgres unique violation (23505), looking through Drizzle's wrapper. */
function uniqueViolation(err: unknown): string | undefined {
  const candidates = [err, (err as { cause?: unknown } | null)?.cause];
  for (const c of candidates) {
    const e = c as { code?: string; constraint_name?: string; constraint?: string } | null | undefined;
    if (e?.code === '23505') return e.constraint_name ?? e.constraint ?? '';
  }
  return undefined;
}

/**
 * Eval data access: cases, per-owner dataset versions, suite runs and case results.
 * Every method is workspace-scoped; each transaction lives inside one method. Executor
 * writes are conditional on the run still being active and return whether a row changed.
 */
export class EvalRepository implements EvalStore {
  constructor(private db: Db) {}

  async listCases(workspaceId: string, owner: OwnerRef): Promise<CaseListRow[]> {
    const cases = await this.db
      .select()
      .from(t.evalCases)
      .where(ownerCases(workspaceId, owner))
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    if (cases.length === 0) return [];
    // Newest result per case (Q4): the case's result in the newest run that has one.
    const latest = await this.db
      .selectDistinctOn([t.evalCaseResults.caseId], {
        caseId: t.evalCaseResults.caseId,
        status: t.evalCaseResults.status,
        expectation: t.evalCaseResults.expectation,
        kept: t.evalCaseResults.kept,
        durationMs: t.evalCaseResults.durationMs,
        costUsd: t.evalCaseResults.costUsd,
      })
      .from(t.evalCaseResults)
      .innerJoin(t.evalSuiteRuns, eq(t.evalCaseResults.runId, t.evalSuiteRuns.id))
      .where(
        and(
          eq(t.evalSuiteRuns.workspaceId, workspaceId),
          inArray(
            t.evalCaseResults.caseId,
            cases.map((c) => c.id),
          ),
        ),
      )
      .orderBy(t.evalCaseResults.caseId, desc(t.evalSuiteRuns.createdAt));
    const byCase = new Map(latest.map((l) => [l.caseId, l]));
    return cases.map((c) => {
      const l = byCase.get(c.id);
      return {
        case: c,
        lastResult: l
          ? {
              status: l.status,
              expectedCount: l.expectation.filter((i) => i.kind === 'must_find').length,
              gotCount: l.kept.length,
              durationMs: l.durationMs,
              costUsd: l.costUsd,
            }
          : null,
      };
    });
  }

  async getCase(workspaceId: string, caseId: string): Promise<EvalCaseRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.id, caseId), eq(t.evalCases.workspaceId, workspaceId)));
    return row;
  }

  async findCaseBySourceFinding(workspaceId: string, findingId: string): Promise<EvalCaseRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.sourceFindingId, findingId)))
      .orderBy(asc(t.evalCases.createdAt))
      .limit(1);
    return row;
  }

  async createCase(workspaceId: string, owner: OwnerRef, data: CaseWrite): Promise<CaseWriteResult> {
    try {
      const row = await this.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(t.evalCases)
          .values({
            workspaceId,
            ownerKind: owner.kind,
            ownerId: owner.id,
            name: data.name,
            inputDiff: data.inputDiff,
            inputMeta: data.inputMeta,
            expectedOutput: data.expectedOutput,
            notes: data.notes,
            sourceFindingId: data.sourceFindingId ?? null,
          })
          .returning();
        await bumpDataset(tx, workspaceId, owner);
        return inserted as EvalCaseRow;
      });
      return { status: 'ok', case: row };
    } catch (err) {
      if (uniqueViolation(err) === NAME_INDEX) return { status: 'name_conflict' };
      throw err;
    }
  }

  async updateCase(workspaceId: string, caseId: string, data: CaseWrite): Promise<CaseWriteResult> {
    try {
      const row = await this.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(t.evalCases)
          .set({
            name: data.name,
            inputDiff: data.inputDiff,
            inputMeta: data.inputMeta,
            expectedOutput: data.expectedOutput,
            notes: data.notes,
            updatedAt: new Date(),
          })
          .where(and(eq(t.evalCases.id, caseId), eq(t.evalCases.workspaceId, workspaceId)))
          .returning();
        if (!updated) return undefined;
        await bumpDataset(tx, workspaceId, { kind: updated.ownerKind, id: updated.ownerId });
        return updated;
      });
      return row ? { status: 'ok', case: row } : { status: 'not_found' };
    } catch (err) {
      if (uniqueViolation(err) === NAME_INDEX) return { status: 'name_conflict' };
      throw err;
    }
  }

  async deleteCase(workspaceId: string, caseId: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [deleted] = await tx
        .delete(t.evalCases)
        .where(and(eq(t.evalCases.id, caseId), eq(t.evalCases.workspaceId, workspaceId)))
        .returning();
      if (!deleted) return false;
      await bumpDataset(tx, workspaceId, { kind: deleted.ownerKind, id: deleted.ownerId });
      return true;
    });
  }

  async snapshotOwner(workspaceId: string, owner: OwnerRef): Promise<OwnerSnapshot> {
    return this.db.transaction(
      async (tx) => {
        const [dataset] = await tx
          .select({ version: t.evalDatasets.version })
          .from(t.evalDatasets)
          .where(and(eq(t.evalDatasets.ownerKind, owner.kind), eq(t.evalDatasets.ownerId, owner.id)));
        const cases = await tx
          .select()
          .from(t.evalCases)
          .where(ownerCases(workspaceId, owner))
          .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
        return { datasetVersion: dataset?.version ?? 0, cases };
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  async insertRun(run: NewRun): Promise<InsertRunResult> {
    try {
      const [row] = await this.db
        .insert(t.evalSuiteRuns)
        .values({
          workspaceId: run.workspaceId,
          ownerKind: run.owner.kind,
          ownerId: run.owner.id,
          scope: run.scope,
          status: 'queued',
          progressTotal: run.total,
          datasetVersion: run.datasetVersion,
          agentVersion: run.agentVersion,
          skillVersions: run.skillVersions,
          provider: run.provider,
          model: run.model,
          strategy: run.strategy,
          snapshot: run.snapshot,
        })
        .returning({ id: t.evalSuiteRuns.id });
      return { runId: (row as { id: string }).id };
    } catch (err) {
      if (uniqueViolation(err) !== ACTIVE_INDEX) throw err;
      const [active] = await this.db
        .select({ id: t.evalSuiteRuns.id })
        .from(t.evalSuiteRuns)
        .where(
          and(
            eq(t.evalSuiteRuns.ownerKind, run.owner.kind),
            eq(t.evalSuiteRuns.ownerId, run.owner.id),
            inArray(t.evalSuiteRuns.status, [...ACTIVE]),
          ),
        );
      if (!active) throw err;
      return { activeRunId: active.id };
    }
  }

  async sweepInterrupted(
    workspaceId: string,
    owner: OwnerRef,
    createdBefore: Date,
    finishedAt: Date,
  ): Promise<number> {
    const rows = await this.db
      .update(t.evalSuiteRuns)
      .set({ status: 'failed', error: INTERRUPTED_ERROR, finishedAt })
      .where(
        and(
          eq(t.evalSuiteRuns.workspaceId, workspaceId),
          eq(t.evalSuiteRuns.ownerKind, owner.kind),
          eq(t.evalSuiteRuns.ownerId, owner.id),
          inArray(t.evalSuiteRuns.status, [...ACTIVE]),
          lt(t.evalSuiteRuns.createdAt, createdBefore),
        ),
      )
      .returning({ id: t.evalSuiteRuns.id });
    return rows.length;
  }

  async markRunning(runId: string, startedAt: Date): Promise<boolean> {
    const rows = await this.db
      .update(t.evalSuiteRuns)
      .set({ status: 'running', startedAt })
      .where(and(eq(t.evalSuiteRuns.id, runId), inArray(t.evalSuiteRuns.status, [...ACTIVE])))
      .returning({ id: t.evalSuiteRuns.id });
    return rows.length > 0;
  }

  async saveCaseResult(runId: string, result: CaseResultWrite, progressDone: number): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .update(t.evalSuiteRuns)
        .set({ progressDone })
        .where(and(eq(t.evalSuiteRuns.id, runId), inArray(t.evalSuiteRuns.status, [...ACTIVE])))
        .returning({ id: t.evalSuiteRuns.id });
      if (rows.length === 0) return false;
      await tx.insert(t.evalCaseResults).values({ runId, ...result });
      return true;
    });
  }

  async finishRun(runId: string, f: RunFinish): Promise<boolean> {
    const rows = await this.db
      .update(t.evalSuiteRuns)
      .set({
        status: f.status,
        recall: f.recall,
        precision: f.precision,
        citationAccuracy: f.citationAccuracy,
        invalidCitations: f.invalidCitations,
        passed: f.passed,
        scored: f.scored,
        costUsd: f.costUsd,
        durationMs: f.durationMs,
        error: f.error,
        finishedAt: f.finishedAt,
      })
      .where(and(eq(t.evalSuiteRuns.id, runId), inArray(t.evalSuiteRuns.status, [...ACTIVE])))
      .returning({ id: t.evalSuiteRuns.id });
    return rows.length > 0;
  }

  async listRuns(workspaceId: string, owner: OwnerRef): Promise<EvalSuiteRunRow[]> {
    return this.db
      .select()
      .from(t.evalSuiteRuns)
      .where(
        and(
          eq(t.evalSuiteRuns.workspaceId, workspaceId),
          eq(t.evalSuiteRuns.ownerKind, owner.kind),
          eq(t.evalSuiteRuns.ownerId, owner.id),
        ),
      )
      .orderBy(desc(t.evalSuiteRuns.createdAt), desc(t.evalSuiteRuns.id));
  }

  async countCasesByOwner(workspaceId: string, kind: OwnerRef['kind']): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ ownerId: t.evalCases.ownerId, n: sql<number>`count(*)::int` })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.ownerKind, kind)))
      .groupBy(t.evalCases.ownerId);
    return new Map(rows.map((r) => [r.ownerId, r.n]));
  }

  async listCountedRuns(workspaceId: string, owner: OwnerRef): Promise<EvalSuiteRunRow[]> {
    return this.db
      .select()
      .from(t.evalSuiteRuns)
      .where(
        and(
          eq(t.evalSuiteRuns.workspaceId, workspaceId),
          eq(t.evalSuiteRuns.ownerKind, owner.kind),
          eq(t.evalSuiteRuns.ownerId, owner.id),
          COUNTED,
        ),
      )
      .orderBy(desc(t.evalSuiteRuns.createdAt), desc(t.evalSuiteRuns.id));
  }

  async listCountedRunsByKind(workspaceId: string, kind: OwnerRef['kind']): Promise<EvalSuiteRunRow[]> {
    return this.db
      .select()
      .from(t.evalSuiteRuns)
      .where(and(eq(t.evalSuiteRuns.workspaceId, workspaceId), eq(t.evalSuiteRuns.ownerKind, kind), COUNTED))
      .orderBy(desc(t.evalSuiteRuns.createdAt), desc(t.evalSuiteRuns.id));
  }

  async listRecentRunsByKind(
    workspaceId: string,
    kind: OwnerRef['kind'],
    limit: number,
  ): Promise<EvalSuiteRunRow[]> {
    return this.db
      .select()
      .from(t.evalSuiteRuns)
      .where(and(eq(t.evalSuiteRuns.workspaceId, workspaceId), eq(t.evalSuiteRuns.ownerKind, kind)))
      .orderBy(desc(t.evalSuiteRuns.createdAt), desc(t.evalSuiteRuns.id))
      .limit(limit);
  }

  async sweepInterruptedAll(workspaceId: string, createdBefore: Date, finishedAt: Date): Promise<number> {
    const rows = await this.db
      .update(t.evalSuiteRuns)
      .set({ status: 'failed', error: INTERRUPTED_ERROR, finishedAt })
      .where(
        and(
          eq(t.evalSuiteRuns.workspaceId, workspaceId),
          inArray(t.evalSuiteRuns.status, [...ACTIVE]),
          lt(t.evalSuiteRuns.createdAt, createdBefore),
        ),
      )
      .returning({ id: t.evalSuiteRuns.id });
    return rows.length;
  }

  async getRun(workspaceId: string, runId: string): Promise<RunWithResults | undefined> {
    const [run] = await this.db
      .select()
      .from(t.evalSuiteRuns)
      .where(and(eq(t.evalSuiteRuns.id, runId), eq(t.evalSuiteRuns.workspaceId, workspaceId)));
    if (!run) return undefined;
    const results: EvalCaseResultRow[] = await this.db
      .select()
      .from(t.evalCaseResults)
      .where(eq(t.evalCaseResults.runId, runId))
      .orderBy(asc(t.evalCaseResults.position));
    return { run, results };
  }

  async deleteOwnerData(workspaceId: string, owner: OwnerRef): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Results go with their runs (FK cascade); cases and the dataset row have no FK to the owner.
      await tx
        .delete(t.evalSuiteRuns)
        .where(
          and(
            eq(t.evalSuiteRuns.workspaceId, workspaceId),
            eq(t.evalSuiteRuns.ownerKind, owner.kind),
            eq(t.evalSuiteRuns.ownerId, owner.id),
          ),
        );
      await tx.delete(t.evalCases).where(ownerCases(workspaceId, owner));
      await tx
        .delete(t.evalDatasets)
        .where(
          and(
            eq(t.evalDatasets.workspaceId, workspaceId),
            eq(t.evalDatasets.ownerKind, owner.kind),
            eq(t.evalDatasets.ownerId, owner.id),
          ),
        );
    });
  }
}

function ownerCases(workspaceId: string, owner: OwnerRef) {
  return and(
    eq(t.evalCases.workspaceId, workspaceId),
    eq(t.evalCases.ownerKind, owner.kind),
    eq(t.evalCases.ownerId, owner.id),
  );
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Bump the owner's dataset version by 1, creating it at 1 on the first case write. */
async function bumpDataset(tx: Tx, workspaceId: string, owner: OwnerRef): Promise<void> {
  await tx
    .insert(t.evalDatasets)
    .values({ workspaceId, ownerKind: owner.kind, ownerId: owner.id, version: 1 })
    .onConflictDoUpdate({
      target: [t.evalDatasets.ownerKind, t.evalDatasets.ownerId],
      set: { version: sql`${t.evalDatasets.version} + 1` },
    });
}
