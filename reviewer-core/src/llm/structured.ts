import { z } from 'zod';
import { zodResponseFormat } from 'openai/helpers/zod';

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
  /** Last ~300 chars of the last attempt's raw output. */
  readonly rawTail: string;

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
      raw: string;
    },
  ) {
    const issues = d.issues.replace(/\s*\n\s*/g, '; ').replace(/^-\s*/, '');
    const shown = issues.length > 400 ? `${issues.slice(0, 400)}…` : issues;
    super(
      `${provider} structured output failed schema validation for ${d.schemaName} after ` +
        `${d.attempts} attempt(s) (finish_reason=${d.finishReason ?? 'unknown'}): ${shown}`,
    );
    this.name = 'StructuredOutputError';
    this.schemaName = d.schemaName;
    this.attempts = d.attempts;
    this.issues = d.issues;
    this.finishReason = d.finishReason;
    this.tokensIn = d.tokensIn;
    this.tokensOut = d.tokensOut;
    this.costUsd = d.costUsd;
    this.rawTail = d.raw.length > 300 ? `…${d.raw.slice(-300)}` : d.raw;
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
