import { and, asc, count, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { CHUNK_INSERT_BATCH } from './constants.js';

/** The persisted state of a repository's manual doc index. */
export interface DocIndexStateRow {
  status: 'running' | 'done' | 'error';
  filesIndexed: number;
  chunksIndexed: number;
  embeddingsOff: boolean;
  error: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}

export interface DocChunkInput {
  path: string;
  content: string;
  source: 'docs' | 'spec';
  /** `null` when embeddings are off or failed. */
  embedding: number[] | null;
}

export interface DocUsage {
  agents: number;
  skills: number;
}

/**
 * Data access for the Project Context folder: ordered attachments per
 * (agent|skill, repository), the doc-index state and the doc chunks. Every method
 * is scoped by `workspaceId`; transactions stay inside a method.
 */
export class ProjectContextRepository {
  constructor(private readonly db: Db) {}

  // ---- Attachments -----------------------------------------------------------

  async agentDocs(workspaceId: string, agentId: string, repoId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.agentContextDocs.path })
      .from(t.agentContextDocs)
      .where(
        and(
          eq(t.agentContextDocs.workspaceId, workspaceId),
          eq(t.agentContextDocs.agentId, agentId),
          eq(t.agentContextDocs.repoId, repoId),
        ),
      )
      .orderBy(asc(t.agentContextDocs.position));
    return rows.map((r) => r.path);
  }

  /** Replace the agent's whole ordered list for a repository (position = index). */
  async replaceAgentDocs(
    workspaceId: string,
    agentId: string,
    repoId: string,
    paths: string[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.agentContextDocs)
        .where(
          and(
            eq(t.agentContextDocs.workspaceId, workspaceId),
            eq(t.agentContextDocs.agentId, agentId),
            eq(t.agentContextDocs.repoId, repoId),
          ),
        );
      if (paths.length === 0) return;
      await tx
        .insert(t.agentContextDocs)
        .values(paths.map((path, position) => ({ workspaceId, agentId, repoId, path, position })));
    });
  }

  async skillDocs(workspaceId: string, skillId: string, repoId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.skillContextDocs.path })
      .from(t.skillContextDocs)
      .where(
        and(
          eq(t.skillContextDocs.workspaceId, workspaceId),
          eq(t.skillContextDocs.skillId, skillId),
          eq(t.skillContextDocs.repoId, repoId),
        ),
      )
      .orderBy(asc(t.skillContextDocs.position));
    return rows.map((r) => r.path);
  }

  async replaceSkillDocs(
    workspaceId: string,
    skillId: string,
    repoId: string,
    paths: string[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.skillContextDocs)
        .where(
          and(
            eq(t.skillContextDocs.workspaceId, workspaceId),
            eq(t.skillContextDocs.skillId, skillId),
            eq(t.skillContextDocs.repoId, repoId),
          ),
        );
      if (paths.length === 0) return;
      await tx
        .insert(t.skillContextDocs)
        .values(paths.map((path, position) => ({ workspaceId, skillId, repoId, path, position })));
    });
  }

  /** Attached paths (ordered) of several skills for one repository, keyed by skill id. */
  async skillDocsFor(
    workspaceId: string,
    skillIds: string[],
    repoId: string,
  ): Promise<Map<string, string[]>> {
    const byId = new Map<string, string[]>();
    if (skillIds.length === 0) return byId;
    const rows = await this.db
      .select({ skillId: t.skillContextDocs.skillId, path: t.skillContextDocs.path })
      .from(t.skillContextDocs)
      .where(
        and(
          eq(t.skillContextDocs.workspaceId, workspaceId),
          eq(t.skillContextDocs.repoId, repoId),
          inArray(t.skillContextDocs.skillId, skillIds),
        ),
      )
      .orderBy(asc(t.skillContextDocs.position));
    for (const r of rows) {
      const list = byId.get(r.skillId) ?? [];
      list.push(r.path);
      byId.set(r.skillId, list);
    }
    return byId;
  }

  /** How many agents and skills have each path attached for this repository. */
  async usageCounts(workspaceId: string, repoId: string): Promise<Map<string, DocUsage>> {
    const [agentRows, skillRows] = await Promise.all([
      this.db
        .select({ path: t.agentContextDocs.path, n: count() })
        .from(t.agentContextDocs)
        .where(and(eq(t.agentContextDocs.workspaceId, workspaceId), eq(t.agentContextDocs.repoId, repoId)))
        .groupBy(t.agentContextDocs.path),
      this.db
        .select({ path: t.skillContextDocs.path, n: count() })
        .from(t.skillContextDocs)
        .where(and(eq(t.skillContextDocs.workspaceId, workspaceId), eq(t.skillContextDocs.repoId, repoId)))
        .groupBy(t.skillContextDocs.path),
    ]);
    const usage = new Map<string, DocUsage>();
    for (const r of agentRows) usage.set(r.path, { agents: Number(r.n), skills: 0 });
    for (const r of skillRows) {
      const prev = usage.get(r.path) ?? { agents: 0, skills: 0 };
      usage.set(r.path, { ...prev, skills: Number(r.n) });
    }
    return usage;
  }

  // ---- Doc index state -------------------------------------------------------

  async getIndexState(workspaceId: string, repoId: string): Promise<DocIndexStateRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.docIndexState)
      .where(and(eq(t.docIndexState.workspaceId, workspaceId), eq(t.docIndexState.repoId, repoId)));
    return row;
  }

  /**
   * Atomically claim the index run: succeeds when there is no row, the row is not
   * `running`, or it started before `staleBefore` (a crashed run). `false` means
   * another run is live (AC-46).
   */
  async tryStartIndex(workspaceId: string, repoId: string, staleBefore: Date): Promise<boolean> {
    const started = await this.db
      .insert(t.docIndexState)
      .values({ repoId, workspaceId, status: 'running' })
      .onConflictDoUpdate({
        target: t.docIndexState.repoId,
        set: {
          status: 'running',
          filesIndexed: 0,
          chunksIndexed: 0,
          embeddingsOff: false,
          error: null,
          startedAt: new Date(),
          finishedAt: null,
        },
        setWhere: and(
          eq(t.docIndexState.workspaceId, workspaceId),
          or(sql`${t.docIndexState.status} <> 'running'`, lt(t.docIndexState.startedAt, staleBefore)),
        ),
      })
      .returning({ repoId: t.docIndexState.repoId });
    return started.length > 0;
  }

  async finishIndex(
    workspaceId: string,
    repoId: string,
    result: { filesIndexed: number; chunksIndexed: number; embeddingsOff: boolean },
  ): Promise<void> {
    await this.db
      .update(t.docIndexState)
      .set({ status: 'done', ...result, error: null, finishedAt: new Date() })
      .where(and(eq(t.docIndexState.workspaceId, workspaceId), eq(t.docIndexState.repoId, repoId)));
  }

  async failIndex(workspaceId: string, repoId: string, message: string): Promise<void> {
    await this.db
      .update(t.docIndexState)
      .set({ status: 'error', error: message, finishedAt: new Date() })
      .where(and(eq(t.docIndexState.workspaceId, workspaceId), eq(t.docIndexState.repoId, repoId)));
  }

  // ---- Doc chunks ------------------------------------------------------------

  /** Replace the repository's doc chunks (`source` docs/spec) in one transaction; code chunks stay. */
  async replaceDocChunks(
    workspaceId: string,
    repoId: string,
    chunks: DocChunkInput[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.codeChunks)
        .where(
          and(
            eq(t.codeChunks.workspaceId, workspaceId),
            eq(t.codeChunks.repoId, repoId),
            inArray(t.codeChunks.source, ['docs', 'spec']),
          ),
        );
      for (let i = 0; i < chunks.length; i += CHUNK_INSERT_BATCH) {
        await tx.insert(t.codeChunks).values(
          chunks.slice(i, i + CHUNK_INSERT_BATCH).map((c) => ({
            workspaceId,
            repoId,
            path: c.path,
            content: c.content,
            source: c.source,
            embedding: c.embedding,
          })),
        );
      }
    });
  }
}
