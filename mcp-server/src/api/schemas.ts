/**
 * Lenient wire schemas for the DevDigest API responses this package reads.
 * Only the fields we use are declared; `.passthrough()` keeps unknown fields from
 * failing the parse. Defined locally on purpose (plan D5): aliasing
 * server/src/vendor/shared would load a second zod instance. Each schema cites
 * its source contract — keep them in sync.
 */
import { z } from 'zod';
import { SEVERITIES } from '../constants.js';

/** server/src/vendor/shared/contracts/platform.ts:142 (Repo) */
export const RepoWire = z.object({ id: z.string(), full_name: z.string() }).passthrough();

/** server/src/vendor/shared/contracts/knowledge.ts:176 (Agent) */
export const AgentWire = z
  .object({
    id: z.string(),
    name: z.string(),
    model: z.string(),
    enabled: z.boolean(),
    // knowledge.ts:179 declares it required; kept lenient so an older API can't fail the parse.
    description: z.string().nullish(),
  })
  .passthrough();

/** server/src/modules/pulls/helpers.ts:105 (PrDetail mapper) — only the identity fields. */
export const PullWire = z.object({ id: z.string(), number: z.number().int(), title: z.string() }).passthrough();

/** server/src/modules/reviews/service.ts:112 (runReview return) */
export const RunStartedWire = z
  .object({
    runs: z.array(z.object({ run_id: z.string(), agent_id: z.string(), agent_name: z.string() }).passthrough()),
  })
  .passthrough();

/** server/src/vendor/shared/contracts/trace.ts:98 (RunSummary) */
export const RunWire = z
  .object({
    run_id: z.string(),
    agent_id: z.string().nullable(),
    agent_name: z.string().nullable(),
    status: z.string().nullable(),
    error: z.string().nullable(),
    duration_ms: z.number().nullable(),
    cost_usd: z.number().nullable(),
  })
  .passthrough();

/** server/src/modules/reviews/repository/run.repo.ts:22 (activeRunsForPull) */
export const ActiveRunWire = z
  .object({ run_id: z.string(), agent_id: z.string().nullable(), agent_name: z.string().nullable() })
  .passthrough();

/** server/src/modules/reviews/helpers.ts:12 (ReviewDtoFinding) + contracts/findings.ts:47 (Finding) */
export const FindingWire = z
  .object({
    id: z.string(),
    severity: z.enum(SEVERITIES),
    category: z.string(),
    title: z.string(),
    file: z.string(),
    start_line: z.number(),
    end_line: z.number(),
    rationale: z.string(),
    suggestion: z.string().nullish(),
    confidence: z.number(),
    kind: z.string().nullish(),
    accepted_at: z.string().nullable(),
    dismissed_at: z.string().nullable(),
  })
  .passthrough();

/** server/src/modules/reviews/helpers.ts:18 (ReviewDto). `verdict` is free text (no enum). */
export const ReviewWire = z
  .object({
    id: z.string(),
    agent_id: z.string().nullable(),
    run_id: z.string().nullable(),
    agent_name: z.string().nullish(),
    kind: z.string(),
    verdict: z.string().nullable(),
    summary: z.string().nullable(),
    score: z.number().nullable(),
    created_at: z.string(),
    findings: z.array(FindingWire),
  })
  .passthrough();

/** server/src/modules/conventions/schemas.ts:12 (ConventionView) + :20 (ConventionList) — route-local, not vendored. */
export const ConventionListWire = z
  .object({
    conventions: z.array(
      z
        .object({
          rule: z.string(),
          status: z.string(),
          category: z.string().nullable(),
          evidence_path: z.string(),
          confidence: z.number(),
        })
        .passthrough(),
    ),
    last_scan_at: z.string().nullable(),
  })
  .passthrough();

/** server/src/vendor/shared/contracts/platform.ts:288 (ApiErrorBody) */
export const ApiErrorWire = z.object({
  error: z.object({ code: z.string(), message: z.string() }).passthrough(),
});

/**
 * server/src/modules/blast/schemas.ts (BlastRadiusResponse) = server/src/vendor/shared/contracts/brief.ts:87
 * (BlastRadius) + degraded metadata. Route: GET /pulls/:id/blast.
 */
export const BlastWire = z
  .object({
    changed_symbols: z.array(z.object({ name: z.string(), file: z.string(), kind: z.string() }).passthrough()),
    downstream: z.array(
      z
        .object({
          symbol: z.string(),
          callers: z.array(z.object({ name: z.string(), file: z.string(), line: z.number().int() }).passthrough()),
          endpoints_affected: z.array(z.string()),
          crons_affected: z.array(z.string()),
        })
        .passthrough(),
    ),
    summary: z.string(),
    degraded: z.boolean(),
    reason: z.string().nullable(),
    indexed_sha: z.string().nullable(),
    stats: z
      .object({
        symbols: z.number().int(),
        callers: z.number().int(),
        endpoints: z.number().int(),
        crons: z.number().int(),
      })
      .passthrough(),
    other_endpoints: z.array(z.string()),
  })
  .passthrough();
