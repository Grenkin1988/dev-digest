import { z } from 'zod';
import { BlastRadius } from '@devdigest/shared';
import { BLAST_DEGRADED_REASONS } from './constants.js';

/**
 * Response of `GET /pulls/:id/blast`: the `BlastRadius` contract plus degraded
 * metadata. A flat extension (not a wrapper), so any response still parses as
 * `BlastRadius` (Zod strips the extra keys). Kept module-local on purpose:
 * `vendor/shared` is do-not-touch.
 */
export const BlastRadiusResponse = BlastRadius.extend({
  degraded: z.boolean(),
  reason: z.enum(BLAST_DEGRADED_REASONS).nullable(),
  /** `repo_index_state.last_indexed_sha`: the commit the caller lines refer to. */
  indexed_sha: z.string().nullable(),
  stats: z.object({
    symbols: z.number().int(),
    callers: z.number().int(),
    endpoints: z.number().int(),
    crons: z.number().int(),
  }),
  /** Facade endpoints not attributable to any symbol group. */
  other_endpoints: z.array(z.string()),
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;
