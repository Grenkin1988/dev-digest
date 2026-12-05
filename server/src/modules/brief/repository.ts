import { eq } from 'drizzle-orm';
import { PrBriefRecord } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * Brief data access. Owns `pr_brief` (`pr_id` PK, cascade, `json`). The caller
 * (BriefService) has already proven the PR belongs to the workspace, so queries
 * are keyed by the PK (same pattern as `IntentRepository`).
 */
export class BriefRepository {
  constructor(private db: Db) {}

  /** The stored brief, or `undefined` when none exists or the stored JSON no longer fits the contract. */
  async getForPull(prId: string): Promise<PrBriefRecord | undefined> {
    const [row] = await this.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    if (!row) return undefined;
    const parsed = PrBriefRecord.safeParse(row.json);
    return parsed.success ? parsed.data : undefined;
  }

  /** Insert or replace the one brief of the PR. */
  async upsert(prId: string, record: PrBriefRecord): Promise<void> {
    await this.db
      .insert(t.prBrief)
      .values({ prId, json: record })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: record } });
  }
}
