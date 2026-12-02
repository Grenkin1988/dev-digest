/**
 * Shared MCP-facing pieces: flat argument schemas, output schemas and the
 * result/error envelopes. Contract source: docs/plans/2026-11-30-devdigest-mcp-server.md
 * (Tool contracts). Every outputSchema is ONE top-level object (MCP requires
 * `type: "object"`), never a union.
 */
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { SEVERITIES } from '../constants.js';
import { ApiFailure, apiFailureToToolError, ToolError } from '../domain/errors.js';

// ---- flat inputs -------------------------------------------------------------

export const repo = z.string().min(3).describe('Repository as "owner/name", e.g. "acme/payments-api".');
export const pr = z
  .union([z.number().int().positive(), z.string().min(1)])
  .describe('Pull request: number (482), "#482" or GitHub PR URL.');
export const agent = z
  .string()
  .min(1)
  .describe('Reviewer agent name or id from list_agents, e.g. "Security Reviewer".');

export const Severity = z.enum(SEVERITIES);

// ---- outputs ----------------------------------------------------------------

export const Counts = z.object({
  CRITICAL: z.number().int(),
  WARNING: z.number().int(),
  SUGGESTION: z.number().int(),
});

export const Finding = z.object({
  severity: Severity,
  file: z.string(),
  start_line: z.number().int().nullable(),
  end_line: z.number().int().nullable(),
  title: z.string(),
  // only with response_format="detailed":
  id: z.string().optional(),
  category: z.string().optional(),
  kind: z.string().optional(),
  confidence: z.number().optional(),
  rationale: z.string().optional(),
  suggestion: z.string().nullable().optional(),
  accepted: z.boolean().optional(),
});

export const RunReview = z.object({
  run_id: z.string().nullable(),
  agent: z.string().nullable(),
  reviewed_at: z.string(),
  verdict: z.string(),
  score: z.number().nullable(),
  counts: Counts,
  total: z.number().int(),
  returned: z.number().int(),
  truncated: z.boolean(),
  findings: z.array(Finding),
});

export const ReviewResult = {
  repo: z.string(),
  pr: z.number().int(),
  agent: z.string().nullable(),
  run_id: z.string().nullable(),
  reviewed_at: z.string(),
  verdict: z.string(), // free text server-side (server/src/modules/reviews/routes.ts:131)
  score: z.number().nullable(),
  summary: z.string(),
  counts: Counts,
  total: z.number().int(),
  returned: z.number().int(),
  truncated: z.boolean(),
  findings: z.array(Finding),
  /** Only with get_findings all_runs=true. */
  runs: z.array(RunReview).optional(),
  hint: z.string().optional(),
};

export const BlastOutput = {
  repo: z.string(),
  pr: z.number().int(),
  degraded: z.boolean(),
  reason: z.string().nullable(),
  indexed_sha: z.string().nullable(),
  summary: z.string(),
  stats: z.object({
    symbols: z.number().int(),
    callers: z.number().int(),
    endpoints: z.number().int(),
    crons: z.number().int(),
  }),
  symbols: z.array(
    z.object({
      name: z.string(),
      file: z.string().nullable(),
      kind: z.string().nullable(),
      callers_total: z.number().int(),
      callers: z.array(z.string()),
      endpoints: z.array(z.string()),
      crons: z.array(z.string()),
    }),
  ),
  other_endpoints: z.array(z.string()),
  truncated: z.boolean(),
  hint: z.string().optional(),
};

// ---- envelopes ----------------------------------------------------------------

/** Success: structuredContent plus the same JSON as a text block (MCP 2025-11-25 SHOULD). */
export function toResult<T extends object>(data: T): CallToolResult {
  return {
    structuredContent: data as unknown as Record<string, unknown>,
    content: [{ type: 'text', text: JSON.stringify(data) }],
  };
}

export function toErrorResult(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/**
 * Runs a use-case and never throws: expected failures become `isError: true`
 * with a next-step message; anything unexpected is logged to stderr.
 */
export async function runTool<T extends object>(name: string, fn: () => Promise<T>): Promise<CallToolResult> {
  try {
    return toResult(await fn());
  } catch (err) {
    if (err instanceof ToolError) return toErrorResult(err.message);
    if (err instanceof ApiFailure) return toErrorResult(apiFailureToToolError(err).message);
    console.error(`[devdigest-mcp] ${name} failed unexpectedly:`, err);
    const detail = err instanceof Error ? err.message : String(err);
    return toErrorResult(
      `devdigest-mcp hit an unexpected error in ${name}: ${detail}. Retry once; if it repeats, check the MCP server log (stderr).`,
    );
  }
}
