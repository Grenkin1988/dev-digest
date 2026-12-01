import type { DegradedReason } from '../repo-intel/types.js';

/**
 * Why a blast-radius answer is degraded. Mirrors `DegradedReason` in
 * `repo-intel/types.ts`; the `satisfies` keeps the two lists from drifting.
 */
export const BLAST_DEGRADED_REASONS = [
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
] as const satisfies readonly DegradedReason[];

/** Index status values that mean "the persistent index can be read". */
export const INDEX_STATUS_PARTIAL = 'partial';
export const INDEX_STATUS_FAILED = 'failed';

/** Log messages (one line per request). */
export const LOG_MSG_INDEX_READ = 'blast: read prebuilt index';
export const LOG_MSG_DEGRADED_PREFIX = 'blast: degraded';
