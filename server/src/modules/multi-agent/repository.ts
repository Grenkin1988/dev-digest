import { and, count, desc, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { BatchRun, MultiAgentStore, MultiRunHead, MultiRunListRow, RunFinding } from './deps.js';
import type { EstimateRun } from './helpers.js';
import { ESTIMATE_SAMPLE } from './helpers.js';

/**
 * Multi-agent data access (read-only). Every query filters on `workspace_id`.
 * The launch itself lives in the reviews repository (`createMultiRun`).
 */
export class MultiAgentRepository implements MultiAgentStore {
  constructor(private readonly db: Db) {}

  /** Workspace agents, each with its last 5 done local runs (CI runs never count). */
  async estimateRuns(workspaceId: string): Promise<{ agentId: string; runs: EstimateRun[] }[]> {
    const agents = await this.db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId));
    const ranked = this.db
      .select({
        agentId: t.agentRuns.agentId,
        ranAt: t.agentRuns.ranAt,
        durationMs: t.agentRuns.durationMs,
        model: t.agentRuns.model,
        tokensIn: t.agentRuns.tokensIn,
        tokensOut: t.agentRuns.tokensOut,
        costUsd: t.agentRuns.costUsd,
        rn: sql<number>`row_number() over (partition by ${t.agentRuns.agentId} order by ${t.agentRuns.ranAt} desc)`.as(
          'rn',
        ),
      })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.status, 'done'),
          eq(t.agentRuns.source, 'local'),
          isNotNull(t.agentRuns.agentId),
        ),
      )
      .as('ranked');
    const rows = await this.db.select().from(ranked).where(lte(ranked.rn, ESTIMATE_SAMPLE));
    const byAgent = new Map<string, EstimateRun[]>();
    for (const r of rows) {
      if (r.agentId === null) continue;
      const list = byAgent.get(r.agentId) ?? [];
      list.push({
        ranAt: r.ranAt,
        durationMs: r.durationMs,
        model: r.model,
        tokensIn: r.tokensIn,
        tokensOut: r.tokensOut,
        costUsd: r.costUsd,
      });
      byAgent.set(r.agentId, list);
    }
    return agents.map((a) => ({ agentId: a.id, runs: byAgent.get(a.id) ?? [] }));
  }

  async getMultiRun(workspaceId: string, id: string): Promise<MultiRunHead | undefined> {
    const [row] = await this.db
      .select({
        id: t.multiAgentRuns.id,
        prId: t.multiAgentRuns.prId,
        prNumber: t.pullRequests.number,
        ranAt: t.multiAgentRuns.ranAt,
      })
      .from(t.multiAgentRuns)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
      .where(
        and(
          eq(t.multiAgentRuns.workspaceId, workspaceId),
          eq(t.multiAgentRuns.id, id),
          eq(t.pullRequests.workspaceId, workspaceId),
        ),
      );
    return row;
  }

  async latestForPr(workspaceId: string, prId: string, limit: number): Promise<MultiRunListRow[]> {
    return this.db
      .select({
        id: t.multiAgentRuns.id,
        ranAt: t.multiAgentRuns.ranAt,
        agentCount: count(t.agentRuns.id),
      })
      .from(t.multiAgentRuns)
      .leftJoin(
        t.agentRuns,
        and(eq(t.agentRuns.batchId, t.multiAgentRuns.id), eq(t.agentRuns.workspaceId, workspaceId)),
      )
      .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.prId, prId)))
      .groupBy(t.multiAgentRuns.id, t.multiAgentRuns.ranAt)
      .orderBy(desc(t.multiAgentRuns.ranAt), desc(t.multiAgentRuns.id))
      .limit(limit);
  }

  async runsForBatch(workspaceId: string, batchId: string): Promise<BatchRun[]> {
    return this.db
      .select({
        runId: t.agentRuns.id,
        agentId: t.agentRuns.agentId,
        agentName: t.agents.name,
        status: t.agentRuns.status,
        error: t.agentRuns.error,
        durationMs: t.agentRuns.durationMs,
        model: t.agentRuns.model,
        tokensIn: t.agentRuns.tokensIn,
        tokensOut: t.agentRuns.tokensOut,
        costUsd: t.agentRuns.costUsd,
      })
      .from(t.agentRuns)
      .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
      .where(and(eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.batchId, batchId)));
  }

  async findingsForRuns(workspaceId: string, runIds: string[]): Promise<RunFinding[]> {
    if (runIds.length === 0) return [];
    const rows = await this.db
      .select({ runId: t.reviews.runId, row: t.findings })
      .from(t.reviews)
      .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
      .where(
        and(
          eq(t.reviews.workspaceId, workspaceId),
          eq(t.reviews.kind, 'review'),
          inArray(t.reviews.runId, runIds),
        ),
      );
    return rows.flatMap((r) => (r.runId === null ? [] : [{ runId: r.runId, row: r.row }]));
  }
}
