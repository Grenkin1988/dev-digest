import { NotFoundError } from '../../platform/errors.js';
import { LOG_MSG_DEGRADED_PREFIX, LOG_MSG_INDEX_READ } from './constants.js';
import type { BlastDeps } from './deps.js';
import { buildSummary, groupBlast, resolveDegradation } from './helpers.js';
import type { BlastRadiusResponse } from './schemas.js';

/**
 * Blast radius of a PR, read from the prebuilt repo-intel index. LLM-free:
 * one facade read plus one index-state read per request.
 */
export class BlastService {
  constructor(private readonly deps: BlastDeps) {}

  async get(workspaceId: string, prId: string): Promise<BlastRadiusResponse> {
    const startedAt = this.deps.now();

    const repoId = await this.deps.pullRepoId(workspaceId, prId);
    if (!repoId) throw new NotFoundError('Pull request not found');

    // pullFiles throws NotFound for a PR outside the workspace.
    const files = await this.deps.pullFiles(workspaceId, prId);
    const blast = await this.deps.blastRadius(
      repoId,
      files.map((f) => f.path),
    );
    const state = await this.deps.indexState(repoId);

    const { degraded, reason } = resolveDegradation(blast, state, this.deps.repoIntelEnabled);
    const grouped = groupBlast(blast);
    const indexedSha = state.lastIndexedSha ? state.lastIndexedSha : null;

    this.deps.log.info(
      {
        prId,
        repoId,
        files: files.length,
        source: blast.degraded ? 'ripgrep-fallback' : 'persistent-index',
        indexState: state.status,
        indexedSha,
        symbols: grouped.stats.symbols,
        callers: grouped.stats.callers,
        endpoints: grouped.stats.endpoints,
        crons: grouped.stats.crons,
        ms: this.deps.now() - startedAt,
      },
      degraded ? `${LOG_MSG_DEGRADED_PREFIX} (${reason})` : LOG_MSG_INDEX_READ,
    );

    return {
      changed_symbols: grouped.changed_symbols,
      downstream: grouped.downstream,
      summary: buildSummary(grouped.stats, grouped.changed_symbols.length),
      degraded,
      reason,
      indexed_sha: indexedSha,
      stats: grouped.stats,
      other_endpoints: grouped.other_endpoints,
    };
  }
}
