import OpenAI from 'openai';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
} from '@devdigest/shared';
import {
  toJsonSchema,
  parseWithRepair,
  StructuredOutputError,
  sumReasoning,
  type OpenRouterReasoning,
  type OpenRouterStructuredRequest,
  type StructuredResultWithReasoning,
} from './structured.js';

/**
 * The single OpenAI-compatible structured provider, owned by the engine because
 * BOTH consumers need it: the CI runner (the GitHub Action runs reviewer-core
 * directly) and the studio server's openrouter path. Centralizing it here means
 * session grouping, the no-choices guard, request timeouts, and the
 * parse-with-repair loop live in ONE place instead of being duplicated.
 *
 * OpenRouter is OpenAI-compatible, so we drive it with the OpenAI SDK pointed at
 * its baseURL. Only completeStructured is needed by reviewPullRequest; the rest
 * are stubs. Cost attribution is INJECTED (`estimateCost`) so the engine stays
 * free of a pricing table — the server passes its own, the runner passes none.
 *
 * Runaway guard (OpenRouter only): structured calls send a default reasoning setting
 * (`OPENROUTER_STRUCTURED_REASONING`, medium effort, reasoning text excluded; overridable
 * per instance or per request). If routing under `require_parameters` finds no
 * endpoint for it (HTTP 404/503), the attempt is re-sent once without `reasoning`
 * and the model is remembered. `reasoning_tokens` are summed over attempts, and a
 * `finish_reason=length` failure is never re-sent (the same request would be cut off again).
 */

const NOT_SUPPORTED = 'OpenRouterProvider only implements completeStructured';

/**
 * Default `reasoning` for OpenRouter structured calls. `effort: 'medium'` is about 50% of
 * the request's `max_tokens` on budget-based models (~16k of the 32k review cap) and works
 * on effort-based ones, leaving ~16k for the JSON (a whole batched review needs ~2k).
 * Why not 'low' (~20%): on the 2026-12-02 API-contract canary (PR #7, deepseek-v4-flash)
 * 'low' caught 1 of 3 seeded contract breaks, 'medium' caught 3 of 3 with no false
 * positive (one run each). `exclude: true`: the reasoning
 * text is unused, so leave it out of the reply (it is still billed as output).
 * Never combine `effort` with `reasoning.max_tokens`: the API rejects both together.
 */
export const OPENROUTER_STRUCTURED_REASONING = {
  effort: 'medium',
  exclude: true,
} as const satisfies OpenRouterReasoning;

/**
 * HTTP statuses OpenRouter may answer with when `provider.require_parameters` leaves no
 * endpoint that supports every request parameter (docs mention both: 404 for a
 * provider-policy mismatch, 503 for "no available model provider").
 */
const NO_ENDPOINT_STATUSES: readonly number[] = [404, 503];

function isNoEndpointError(e: unknown): boolean {
  if (typeof e !== 'object' || e === null || !('status' in e)) return false;
  return typeof e.status === 'number' && NO_ENDPOINT_STATUSES.includes(e.status);
}

export interface OpenRouterProviderOptions {
  /** OpenAI-compatible base URL (default: OpenRouter). */
  baseURL?: string;
  /** Provider id for traces/gating (default 'openrouter'). */
  id?: 'openai' | 'openrouter';
  /** Per-request timeout (ms) — the SDK retries on timeout/5xx/429 with backoff. */
  timeoutMs?: number;
  maxRetries?: number;
  /** Injected cost estimator; returns USD or null when the model is unknown. */
  estimateCost?: (model: string, tokensIn: number, tokensOut: number) => number | null;
  /**
   * Default `reasoning` request field for OpenRouter calls (default:
   * `OPENROUTER_STRUCTURED_REASONING`). `null` sends nothing. A per-call
   * `req.reasoning` wins over it.
   */
  reasoning?: OpenRouterReasoning | null;
}

export class OpenRouterProvider implements LLMProvider {
  readonly id: 'openai' | 'openrouter';
  private client: OpenAI;
  private baseURL: string;
  private apiKey: string;
  private estimateCost?: OpenRouterProviderOptions['estimateCost'];
  private reasoning: OpenRouterReasoning | null;
  /** Models whose endpoints rejected `reasoning` under require_parameters (no-endpoint 404/503). */
  private noReasoningModels = new Set<string>();

  constructor(apiKey: string, opts: OpenRouterProviderOptions = {}) {
    this.id = opts.id ?? 'openrouter';
    this.reasoning = opts.reasoning === undefined ? OPENROUTER_STRUCTURED_REASONING : opts.reasoning;
    this.apiKey = apiKey;
    this.baseURL = opts.baseURL ?? 'https://openrouter.ai/api/v1';
    this.estimateCost = opts.estimateCost;
    this.client = new OpenAI({
      apiKey,
      baseURL: this.baseURL,
      timeout: opts.timeoutMs ?? 90_000,
      maxRetries: opts.maxRetries ?? 2,
    });
  }

  async completeStructured<T>(
    req: OpenRouterStructuredRequest<T>,
  ): Promise<StructuredResultWithReasoning<T>> {
    const jsonSchema = toJsonSchema(req.schema, req.schemaName);
    const maxRetries = req.maxRetries ?? 2;
    const messages = [...req.messages];
    let tokensIn = 0;
    let tokensOut = 0;
    let costFromApi: number | null = null;
    let lastRaw = '';
    let lastIssues = '';
    let lastFinishReason: string | null = null;
    let reasoningTokens: number | null = null;
    const effectiveReasoning = req.reasoning ?? this.reasoning;
    let sendReasoning =
      this.id === 'openrouter' && effectiveReasoning != null && !this.noReasoningModels.has(req.model);

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      const call = (withReasoning: boolean) =>
        this.client.chat.completions.create({
        model: req.model,
        messages,
        temperature: req.temperature ?? 0,
        ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
        response_format: {
          type: 'json_schema',
          json_schema: { name: req.schemaName, schema: jsonSchema.schema, strict: true },
        },
        // OpenRouter session grouping — extra body field (spread is exempt from
        // excess-property checks). Only sent when talking to OpenRouter.
        ...(this.id === 'openrouter' && req.sessionId ? { session_id: req.sessionId } : {}),
        // OpenRouter usage accounting — ask it to return the REAL generation
        // cost (USD) in `usage.cost`, instead of estimating from a price book.
        // NOTE: OpenRouter now deprecates `usage.include` (usage is always returned);
        // it is harmless, so it stays.
        ...(this.id === 'openrouter' ? { usage: { include: true } } : {}),
        // OpenRouter reasoning control (default effort 'medium', reasoning text excluded).
        ...(withReasoning && effectiveReasoning ? { reasoning: effectiveReasoning } : {}),
        // OpenRouter provider routing — only send to endpoints that support every
        // request parameter (here: strict `response_format: json_schema`). Without it
        // a provider that ignores the schema can be picked, and the output only
        // passes after repair retries (each one re-sends the whole prompt) or never.
        ...(this.id === 'openrouter' ? { provider: { require_parameters: true } } : {}),
        });

      let res: Awaited<ReturnType<typeof call>>;
      try {
        res = await call(sendReasoning);
      } catch (e) {
        // `reasoning` joins require_parameters routing: a model with no endpoint that
        // supports it becomes unroutable. Re-send this attempt once without it and
        // remember the model. The rejected request was not billed. Anything else rethrows.
        if (!sendReasoning || !isNoEndpointError(e)) throw e;
        this.noReasoningModels.add(req.model);
        sendReasoning = false;
        res = await call(false);
      }

      // OpenRouter can return HTTP 200 with no `choices` (an upstream provider
      // error / moderation / free-tier limit in the body) — surface it.
      const choice = res.choices?.[0];
      if (!choice) {
        const errMsg = (res as unknown as { error?: { message?: string } }).error?.message;
        throw new Error(`OpenRouter returned no choices for ${req.schemaName}${errMsg ? `: ${errMsg}` : ''}`);
      }
      lastRaw = choice.message?.content ?? '';
      lastFinishReason = choice.finish_reason ?? null;
      tokensIn += res.usage?.prompt_tokens ?? 0;
      tokensOut += res.usage?.completion_tokens ?? 0;
      reasoningTokens = sumReasoning(
        reasoningTokens,
        res.usage?.completion_tokens_details?.reasoning_tokens,
      );
      // `usage.cost` is an OpenRouter extension (USD), absent from the OpenAI SDK type.
      const apiCost = (res.usage as { cost?: number } | null | undefined)?.cost;
      if (typeof apiCost === 'number') costFromApi = (costFromApi ?? 0) + apiCost;

      const parsed = parseWithRepair(req.schema, lastRaw);
      if (parsed.ok) {
        return {
          data: parsed.data,
          model: req.model,
          tokensIn,
          tokensOut,
          costUsd: costFromApi ?? this.estimateCost?.(req.model, tokensIn, tokensOut) ?? null,
          raw: lastRaw,
          attempts: attempt,
          reasoningTokens,
        };
      }
      lastIssues = parsed.error;
      // Truncated at the output token limit: the same request would be cut off
      // again, so a repair retry only burns another full prompt. Fail fast.
      if (lastFinishReason === 'length') {
        throw new StructuredOutputError('OpenRouter', {
          schemaName: req.schemaName,
          attempts: attempt,
          issues: lastIssues,
          finishReason: lastFinishReason,
          tokensIn,
          tokensOut,
          costUsd: costFromApi ?? this.estimateCost?.(req.model, tokensIn, tokensOut) ?? null,
          reasoningTokens,
          raw: lastRaw,
        });
      }
      messages.push({ role: 'assistant', content: lastRaw });
      messages.push({ role: 'user', content: parsed.repromptMessage });
    }
    throw new StructuredOutputError('OpenRouter', {
      schemaName: req.schemaName,
      attempts: maxRetries + 1,
      issues: lastIssues,
      finishReason: lastFinishReason,
      tokensIn,
      tokensOut,
      costUsd: costFromApi ?? this.estimateCost?.(req.model, tokensIn, tokensOut) ?? null,
      reasoningTokens,
      raw: lastRaw,
    });
  }

  /**
   * List models with pricing from the OpenRouter `/models` endpoint (the OpenAI
   * SDK's models.list strips the `pricing` field, so we fetch raw). Prices are
   * converted from per-token to USD per 1M tokens; cheapest output first.
   */
  async listModels(): Promise<ModelInfo[]> {
    const res = await fetch(`${this.baseURL}/models`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    });
    if (!res.ok) throw new Error(`OpenRouter /models returned ${res.status}`);
    const json = (await res.json()) as {
      data?: Array<{
        id: string;
        name?: string;
        context_length?: number;
        pricing?: { prompt?: string; completion?: string };
      }>;
    };
    const models: ModelInfo[] = (json.data ?? []).map((m) => {
      const prompt = Number(m.pricing?.prompt);
      const completion = Number(m.pricing?.completion);
      // OpenRouter uses -1 as a sentinel for variable-priced router pseudo-models
      // (openrouter/auto etc.) — treat negatives as "unknown" so they don't show
      // as $-1000000 and don't sort to the top of the cheapest list.
      const pricing =
        Number.isFinite(prompt) && Number.isFinite(completion) && prompt >= 0 && completion >= 0
          ? { promptPerM: prompt * 1_000_000, completionPerM: completion * 1_000_000 }
          : null;
      return {
        id: m.id,
        provider: 'openrouter' as const,
        label: m.name ?? null,
        pricing,
        contextLength: m.context_length ?? null,
      };
    });
    return models.sort(
      (a, b) => (a.pricing?.completionPerM ?? Infinity) - (b.pricing?.completionPerM ?? Infinity),
    );
  }
  async complete(_req: CompletionRequest): Promise<CompletionResult> {
    throw new Error(NOT_SUPPORTED);
  }
  async embed(_texts: string[]): Promise<number[][]> {
    throw new Error(NOT_SUPPORTED);
  }
}
