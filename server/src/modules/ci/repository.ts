import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type {
  CiInstallationRecord,
  CiRunRecord,
  CiStore,
  NewCiRun,
  UpsertInstallation,
} from './ports.js';

type InstallationJoin = {
  inst: typeof t.ciInstallations.$inferSelect;
  workspaceId: string;
};

function toInstallation({ inst, workspaceId }: InstallationJoin): CiInstallationRecord {
  return {
    id: inst.id,
    workspaceId,
    agentId: inst.agentId,
    repo: inst.repo,
    targetType: 'gha',
    status: inst.status,
    exportedVersion: inst.exportedVersion,
    prUrl: inst.prUrl,
    installedAt: inst.installedAt,
  };
}

/**
 * CI data access: installations (workspace-scoped through `agents.workspace_id`) and the
 * `source='ci'` slice of `agent_runs`. CI rows keep `pr_id` null, so the PR feed and PR cost
 * queries never see them.
 */
export class CiRepository implements CiStore {
  constructor(private db: Db) {}

  async listInstallations(workspaceId: string, agentId?: string): Promise<CiInstallationRecord[]> {
    const rows = await this.db
      .select({ inst: t.ciInstallations, workspaceId: t.agents.workspaceId })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.ciInstallations.agentId, t.agents.id))
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          ...(agentId ? [eq(t.ciInstallations.agentId, agentId)] : []),
        ),
      )
      .orderBy(desc(t.ciInstallations.installedAt))
      .limit(500);
    return rows.map(toInstallation);
  }

  async findInstallationByRepo(
    workspaceId: string,
    repo: string,
  ): Promise<CiInstallationRecord | undefined> {
    const [row] = await this.db
      .select({ inst: t.ciInstallations, workspaceId: t.agents.workspaceId })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.ciInstallations.agentId, t.agents.id))
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          eq(sql`lower(${t.ciInstallations.repo})`, repo.toLowerCase()),
        ),
      )
      .limit(1);
    return row ? toInstallation(row) : undefined;
  }

  async upsertInstallation(input: UpsertInstallation): Promise<CiInstallationRecord> {
    const [existing] = await this.db
      .select()
      .from(t.ciInstallations)
      .where(and(eq(t.ciInstallations.agentId, input.agentId), eq(t.ciInstallations.repo, input.repo)))
      .limit(1);
    if (existing) {
      const [updated] = await this.db
        .update(t.ciInstallations)
        .set({ exportedVersion: input.exportedVersion, prUrl: input.prUrl, status: 'pr_open' })
        .where(eq(t.ciInstallations.id, existing.id))
        .returning();
      return toInstallation({ inst: updated!, workspaceId: input.workspaceId });
    }
    const [inserted] = await this.db
      .insert(t.ciInstallations)
      .values({
        agentId: input.agentId,
        repo: input.repo,
        targetType: 'gha',
        status: 'pr_open',
        exportedVersion: input.exportedVersion,
        prUrl: input.prUrl,
      })
      .returning();
    return toInstallation({ inst: inserted!, workspaceId: input.workspaceId });
  }

  async knownRunIds(workspaceId: string, ids: number[]): Promise<Set<number>> {
    if (ids.length === 0) return new Set();
    const rows = await this.db
      .select({ id: t.agentRuns.githubRunId })
      .from(t.agentRuns)
      .where(and(eq(t.agentRuns.workspaceId, workspaceId), inArray(t.agentRuns.githubRunId, ids)));
    return new Set(rows.flatMap((r) => (r.id === null ? [] : [r.id])));
  }

  async insertCiRuns(rows: NewCiRun[]): Promise<number> {
    if (rows.length === 0) return 0;
    const inserted = await this.db
      .insert(t.agentRuns)
      .values(rows)
      .onConflictDoNothing({ target: t.agentRuns.githubRunId })
      .returning({ id: t.agentRuns.id });
    return inserted.length;
  }

  async listCiRuns(
    workspaceId: string,
    opts: { agentId?: string; limit: number },
  ): Promise<CiRunRecord[]> {
    const rows = await this.db
      .select({
        id: t.agentRuns.id,
        agentId: t.agentRuns.agentId,
        agentName: t.agents.name,
        repo: t.agentRuns.repo,
        prNumber: t.agentRuns.prNumber,
        githubRunId: t.agentRuns.githubRunId,
        runUrl: t.agentRuns.runUrl,
        verdict: t.agentRuns.verdict,
        findingsCount: t.agentRuns.findingsCount,
        costUsd: t.agentRuns.costUsd,
        durationMs: t.agentRuns.durationMs,
        ranAt: t.agentRuns.ranAt,
        status: t.agentRuns.status,
      })
      .from(t.agentRuns)
      .leftJoin(t.agents, eq(t.agentRuns.agentId, t.agents.id))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.source, 'ci'),
          ...(opts.agentId ? [eq(t.agentRuns.agentId, opts.agentId)] : []),
        ),
      )
      .orderBy(desc(t.agentRuns.ranAt), desc(t.agentRuns.id))
      .limit(opts.limit);
    return rows;
  }
}
