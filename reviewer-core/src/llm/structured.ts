import { z } from 'zod';
import { zodResponseFormat } from 'openai/helpers/zod';
import type { StructuredRequest, StructuredResult } from '@devdigest/shared';

/**
 * structured-output helpers shared by both LLM providers.
 *
 * - `toJsonSchema` converts a Zod schema to a JSON Schema (draft-07, strict
 *   object) by reusing OpenAI's bundled converter — used for OpenAI's
 *   `response_format: json_schema` AND Anthropic forced tool-use `input_schema`.
 * - `parseWithRepair` validates raw model text against the Zod schema and, on
 *   failure, returns a reprompt instruction so the caller can retry-on-error.
 */

export interface JsonSchema {
  schema: Record<string, unknown>;
  name: string;
}

export function toJsonSchema<T>(schema: z.ZodType<T>, name: string): JsonSchema {
  const rf = zodResponseFormat(schema as z.ZodTypeAny, name);
  return { schema: rf.json_schema.schema as Record<string, unknown>, name };
}

/** Best-effort extraction of a JSON object/array from a model's text output. */
export function extractJson(text: string): string {
  const trimmed = text.trim();
  // strip ```json fences
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) return fence[1].trim();
  // find first balanced { … } or [ … ]
  const firstObj = trimmed.indexOf('{');
  const firstArr = trimmed.indexOf('[');
  const start =
    firstObj === -1 ? firstArr : firstArr === -1 ? firstObj : Math.min(firstObj, firstArr);
  if (start === -1) return trimmed;
  const open = trimmed[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  for (let i = start; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return trimmed.slice(start, i + 1);
    }
  }
  return trimmed.slice(start);
}

/**
 * OpenRouter `reasoning` request field. `effort` and `max_tokens` are mutually
 * exclusive on the API ("one of the following, not both"), so the type forbids both.
 */
export type OpenRouterReasoning = (
  | {
      effort?: 'max' | 'xhigh' | 'high' | 'medium' | 'low' | 'minimal' | 'none';
      max_tokens?: never;
    }
  | { max_tokens: number; effort?: never }
) & {
  /** Do not return the reasoning text (it is still generated and billed as output). */
  exclude?: boolean;
  enabled?: boolean;
};

/**
 * reviewer-core-local extension of the shared `StructuredRequest` (which lives in
 * do-not-touch `vendor/shared`): a per-call reasoning override only OpenRouter honours.
 */
export interface OpenRouterStructuredRequest<T> extends StructuredRequest<T> {
  reasoning?: OpenRouterReasoning;
}

/** Shared `StructuredResult` plus the provider-reported hidden-reasoning output tokens. */
export type StructuredResultWithReasoning<T> = StructuredResult<T> & {
  reasoningTokens: number | null;
};

/**
 * Reads the optional `reasoningTokens` of a provider result structurally.
 * `null` when absent (other providers, mocks) or not a finite number.
 */
export function reasoningTokensOf(res: StructuredResult<unknown>): number | null {
  if ('reasoningTokens' in res) {
    const v = res.reasoningTokens;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

/** Diagnostic sum: null only when every part is null (one silent model must not hide a runaway). */
export function sumReasoning(
  a: number | null | undefined,
  b: number | null | undefined,
): number | null {
  if (a == null && b == null) return null;
  return (a ?? 0) + (b ?? 0);
}

/**
 * Thrown when every attempt's output failed the schema. Carries WHY (the last
 * attempt's Zod issues, its finish_reason, the tail of its raw output) and what
 * the failed attempts cost, so a failed run is diagnosable and its spend recorded.
 */
export class StructuredOutputError extends Error {
  readonly schemaName: string;
  readonly attempts: number;
  /** Last attempt's validation issues (one `- path: message` per line). */
  readonly issues: string;
  /** Last attempt's finish_reason (`length` = output truncated). */
  readonly finishReason: string | null;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly costUsd: number | null;
  /**
   * Output tokens the provider reported as hidden reasoning, summed over attempts.
   * `null` = the provider did not report it. Diagnostic only (already part of `tokensOut`).
   */
  readonly reasoningTokens: number | null;
  /** Last ~300 chars of the last attempt's raw output. */
  readonly rawTail: string;
  /** Provider name used in the message (e.g. 'OpenRouter'). */
  readonly provider: string;
  /** Caller-supplied advice appended to the message (e.g. which strategy to use). */
  readonly hint: string | undefined;

  constructor(
    provider: string,
    d: {
      schemaName: string;
      attempts: number;
      issues: string;
      finishReason: string | null;
      tokensIn: number;
      tokensOut: number;
      costUsd: number | null;
      reasoningTokens?: number | null;
      raw: string;
      hint?: string;
    },
  ) {
    const issues = d.issues.replace(/\s*\n\s*/g, '; ').replace(/^-\s*/, '');
    const shown = issues.length > 400 ? `${issues.slice(0, 400)}…` : issues;
    const hint = d.hint ? ` ${d.hint}` : '';
    super(
      d.finishReason === 'length'
        ? // Truncated at the output token limit: a re-send would be cut off again.
          `${provider} structured output for ${d.schemaName} was cut off at the model's output ` +
            `token limit after ${d.attempts} attempt(s) (finish_reason=length); not retried ` +
            `because the same request would be cut off again.${hint} Issues: ${shown}`
        : `${provider} structured output failed schema validation for ${d.schemaName} after ` +
            `${d.attempts} attempt(s) (finish_reason=${d.finishReason ?? 'unknown'}): ${shown}` +
            hint,
    );
    this.name = 'StructuredOutputError';
    this.provider = provider;
    this.hint = d.hint;
    this.schemaName = d.schemaName;
    this.attempts = d.attempts;
    this.issues = d.issues;
    this.finishReason = d.finishReason;
    this.tokensIn = d.tokensIn;
    this.tokensOut = d.tokensOut;
    this.costUsd = d.costUsd;
    this.reasoningTokens = d.reasoningTokens ?? null;
    this.rawTail = d.raw.length > 300 ? `…${d.raw.slice(-300)}` : d.raw;
  }

  /**
   * A copy with extra spend added and/or a hint appended. Used by the engine to
   * fold in the cost of sibling chunks that completed, and to add advice. Keeps
   * name, schema, attempts, issues, finish_reason and raw tail.
   */
  with(patch: {
    hint?: string;
    tokensIn?: number;
    tokensOut?: number;
    costUsd?: number | null;
    reasoningTokens?: number | null;
  }): StructuredOutputError {
    const extraCost = patch.costUsd === undefined ? 0 : patch.costUsd;
    return new StructuredOutputError(this.provider, {
      schemaName: this.schemaName,
      attempts: this.attempts,
      issues: this.issues,
      finishReason: this.finishReason,
      tokensIn: this.tokensIn + (patch.tokensIn ?? 0),
      tokensOut: this.tokensOut + (patch.tokensOut ?? 0),
      // null means "no data": it propagates (same rule as the engine's cost sum).
      costUsd: this.costUsd == null || extraCost == null ? null : this.costUsd + extraCost,
      reasoningTokens: sumReasoning(this.reasoningTokens, patch.reasoningTokens),
      raw: this.rawTail,
      ...(patch.hint ?? this.hint ? { hint: patch.hint ?? this.hint } : {}),
    });
  }
}

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; repromptMessage: string };

export function parseWithRepair<T>(schema: z.ZodType<T>, raw: string): ParseResult<T> {
  let parsedJson: unknown;
  try {
    // Strict json_schema mode returns pure JSON — parse it directly. Only fall
    // back to fence/brace extraction if that fails, because extractJson can be
    // fooled by ``` fences or `{` braces that appear INSIDE JSON string values
    // (e.g. markdown code blocks in an onboarding `body`).
    try {
      parsedJson = JSON.parse(raw.trim());
    } catch {
      parsedJson = JSON.parse(extractJson(raw));
    }
  } catch (e) {
    const msg = `Output was not valid JSON: ${(e as Error).message}`;
    return {
      ok: false,
      error: msg,
      repromptMessage: `${msg}\nReturn ONLY a single valid JSON object matching the schema, no prose.`,
    };
  }
  const result = schema.safeParse(parsedJson);
  if (result.success) return { ok: true, data: result.data };
  const issues = result.error.issues
    .map((i) => `- ${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('\n');
  return {
    ok: false,
    error: issues,
    repromptMessage: `Your JSON did not match the required schema. Fix these and return ONLY valid JSON:\n${issues}`,
  };
}
