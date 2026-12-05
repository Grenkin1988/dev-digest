import type {
  Finding,
  LLMProvider,
  PromptAssembly,
  Review,
  RunEventKind,
  UnifiedDiff,
} from '@devdigest/shared';
import { Review as ReviewSchema } from '@devdigest/shared';
import { assemblePrompt, type ProjectContextDoc } from '../prompt.js';
import { groundFindings, groundingSummary } from '../grounding.js';
import { reduceReviews, scoreFromFindings } from './reduce.js';
import { MAP_CHUNK_MAX_LINES, planMapChunks } from './chunks.js';
import { MAP_CONCURRENCY, mapBounded } from './concurrency.js';
import {
  StructuredOutputError,
  reasoningTokensOf,
  sumReasoning,
  type OpenRouterReasoning,
  type OpenRouterStructuredRequest,
  type StructuredResultWithReasoning,
} from '../llm/structured.js';
import {
  applyScopeFilter,
  ScopedReview,
  type ScopedFinding,
  type ScopeFilterStats,
} from './scope.js';
import type { ReviewIntent } from '../intent/types.js';

/**
 * reviewPullRequest — the review engine entry point.
 *
 * given (diff + resolved agent inputs + injected LLM) → grounded Review.
 *
 * This is the pure core lifted out of the server's `ReviewService.runOneAgent`:
 * assemble prompt → single-pass OR map-reduce per file batch → reduce → SHARED
 * citation-grounding gate. It performs NO I/O beyond the injected LLM provider
 * (no DB, GitHub, fs, memory retrieval, intent, or persistence) — those stay in
 * the caller (server persists + streams SSE; runner posts + writes an artifact).
 *
 * Skill bodies / memory / specs are RESOLVED strings here: the caller turns
 * AgentManifest skill slugs into bodies (DB in the studio, fs in the runner).
 */

/** Default map-reduce threshold. The server passes no override (no server mirror). */
export const DEFAULT_MAP_THRESHOLD_LINES = 400;
/** Default structured-output reprompt retries. The server passes no override (no server mirror). */
export const DEFAULT_REVIEW_MAX_RETRIES = 2;

/**
 * Advice appended to a truncated (finish_reason=length) structured failure: the
 * model's output limit was hit, so the same request must not be re-sent as is.
 */
export const REVIEW_TRUNCATION_HINT =
  'The review output is too large for one call: use strategy "auto" or "map-reduce" for large diffs, or lower MAP_CHUNK_MAX_LINES.';

/**
 * Output token cap of one review call. Measured need: ~1.9k output tokens for a whole
 * 12-chunk review, and a chunk is <= MAP_CHUNK_MAX_LINES lines; a big single-pass answer
 * (~100 findings at ~200 tokens) is ~20k. With low reasoning (~20% of the cap, ~6.5k)
 * about 26k tokens stay for the JSON. A runaway now stops at 1/4 of the 131k provider
 * cap instead of running ~12 min. 16k was too close to a big single-pass answer and 64k
 * still lets a runaway run ~6 min.
 */
export const REVIEW_MAX_OUTPUT_TOKENS = 32_768;

/** A length failure whose reasoning share of the output is at least this is a reasoning runaway. */
export const REASONING_RUNAWAY_RATIO = 0.9;

/**
 * Per-call reasoning override for the one targeted retry of a reasoning runaway.
 * `effort: 'none'` disables reasoning; never add `max_tokens` next to `effort`.
 */
export const REVIEW_REASONING_OFF = {
  effort: 'none',
  exclude: true,
} as const satisfies OpenRouterReasoning;

/**
 * Advice for a length failure caused by hidden reasoning: the "smaller chunks" advice
 * of REVIEW_TRUNCATION_HINT is wrong here.
 */
export function reviewReasoningRunawayHint(reasoningTokens: number, tokensOut: number): string {
  return (
    `The output budget went to hidden reasoning (${reasoningTokens} of ${tokensOut} tokens); ` +
    'pin a model version or switch model — smaller chunks will not help.'
  );
}

function isReasoningRunaway(err: StructuredOutputError): boolean {
  return (
    err.finishReason === 'length' &&
    err.reasoningTokens != null &&
    err.tokensOut > 0 &&
    err.reasoningTokens / err.tokensOut >= REASONING_RUNAWAY_RATIO
  );
}

export type ReviewStrategy = 'auto' | 'single-pass' | 'map-reduce';
export type ReviewMode = 'single-pass' | 'map-reduce';

/** Progress event emitted during a review (server → SSE bus, runner → log). */
export interface ReviewEvent {
  kind: RunEventKind;
  msg: string;
  data?: unknown;
}

export interface ReviewInput {
  /** Agent system prompt (trusted). */
  systemPrompt: string;
  /** Model id understood by the injected provider (e.g. 'deepseek/deepseek-v4-flash'). */
  model: string;
  /** The PR's unified diff (already parsed; hunks carry new-side line numbers). */
  diff: UnifiedDiff;
  /** Injected LLM provider (OpenRouter in CI, OpenAI/Anthropic in the studio). */
  llm: LLMProvider;
  /** 'auto' (default) picks single-pass unless the diff is large + multi-file. */
  strategy?: ReviewStrategy;
  /** Resolved skill bodies (NOT slugs). */
  skills?: string[];
  /** Curated memory items. */
  memory?: string[];
  /** Path-labelled project-context docs (untrusted; delimiter-wrapped downstream). */
  specs?: ProjectContextDoc[];
  /**
   * Optional callers-of-changed-symbols digest (T1.3). Untrusted; rendered
   * before the diff section. Empty/undefined → section omitted.
   */
  callers?: string;
  /**
   * Optional repo skeleton / map (T3). Untrusted; rendered before the project
   * context section. Empty/undefined → section omitted.
   */
  repoMap?: string;
  /** PR author's description/body (untrusted; truncated + delimiter-wrapped in
      the prompt). Empty/undefined → section omitted. */
  prDescription?: string;
  /**
   * Derived PR intent (Intent Layer). Rendered as an unverified-claims section;
   * when present the model also tags each finding `in`/`out` of scope and,
   * if `filter` is true, non-serious out-of-scope findings are dropped after
   * grounding. Undefined → behaviour is byte-identical to before.
   */
  intent?: ReviewIntent;
  /** Task framing line, e.g. "Review PR #482 …". */
  task?: string;
  /** Override the structured-output retry budget. */
  maxRetries?: number;
  /** Override the map-reduce line threshold. */
  mapThresholdLines?: number;
  /** Override the line budget of one map chunk (integer, clamped to >= 1). */
  mapChunkMaxLines?: number;
  /** Override how many map chunks run at once (integer, clamped to >= 1). */
  mapConcurrency?: number;
  /**
   * Override the output token cap of each review call (integer, clamped to >= 1).
   * Default: `REVIEW_MAX_OUTPUT_TOKENS` for an OpenRouter provider, none otherwise.
   */
  maxOutputTokens?: number;
  /**
   * OpenRouter session id — forwarded on every LLM call so all chunks of this
   * review group into one session in the OpenRouter dashboard.
   */
  sessionId?: string;
  /** Progress sink. */
  onEvent?: (e: ReviewEvent) => void;
  /**
   * Cancellation checkpoint, called before each (expensive) chunk LLM call.
   * Supply a function that THROWS to abort mid-run (the caller owns the error
   * type, e.g. the server's RunCancelledError); the engine stays agnostic.
   */
  checkCancelled?: () => void;
}

export interface ReviewOutcome {
  /** The reduced, GROUNDED review (findings that survived the citation gate). */
  review: Review;
  /** Human-readable grounding summary, e.g. "3/4 passed". */
  grounding: string;
  /** Findings dropped by grounding, with reasons (for logs / "never go silent"). */
  dropped: { finding: Finding; reason: string }[];
  /** Which path ran. */
  mode: ReviewMode;
  /** Prompt assembly (for the run trace). Single-pass: the one call; map-reduce: the whole-diff assembly. */
  assembly: PromptAssembly;
  /** Per-chunk labels (for the run trace's tool_calls). */
  chunks: { label: string }[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  /**
   * Output tokens (already inside `tokensOut`) the provider reported as hidden
   * reasoning, summed over chunks. `null` when no provider reported it.
   */
  reasoningTokens: number | null;
  /** Joined raw model outputs (for the run trace). */
  raw: string;
  /** Scope-filter stats; null when no intent was given. */
  scopeFilter: ScopeFilterStats | null;
}

function selectMode(strategy: ReviewStrategy, diff: UnifiedDiff, threshold: number): ReviewMode {
  if (strategy === 'single-pass') return 'single-pass';
  if (strategy === 'map-reduce') return diff.files.length > 1 ? 'map-reduce' : 'single-pass';
  // auto: map-reduce only when the diff is both large AND multi-file (else 1 call).
  const totalLines = diff.files.reduce((n, f) => n + f.additions + f.deletions, 0);
  return totalLines > threshold && diff.files.length > 1 ? 'map-reduce' : 'single-pass';
}

export async function reviewPullRequest(input: ReviewInput): Promise<ReviewOutcome> {
  const threshold = input.mapThresholdLines ?? DEFAULT_MAP_THRESHOLD_LINES;
  const maxRetries = input.maxRetries ?? DEFAULT_REVIEW_MAX_RETRIES;
  const mode = selectMode(input.strategy ?? 'auto', input.diff, threshold);
  const emit = (kind: RunEventKind, msg: string, data?: unknown) =>
    input.onEvent?.({ kind, msg, data });

  const promptParts = {
    system: input.systemPrompt,
    skills: input.skills,
    memory: input.memory,
    specs: input.specs,
    callers: input.callers,
    repoMap: input.repoMap,
    prDescription: input.prDescription,
    intent: input.intent?.text,
    task: input.task,
  };

  // Whole-diff assembly is the trace default; overwritten below for single-pass.
  let assembly: PromptAssembly = assemblePrompt({ ...promptParts, diff: input.diff.raw }).assembly;

  const chunks: { label: string; diffText: string }[] =
    mode === 'map-reduce'
      ? planMapChunks(input.diff, { maxLines: input.mapChunkMaxLines ?? MAP_CHUNK_MAX_LINES })
      : [{ label: 'all files', diffText: input.diff.raw }];
  const total = chunks.length;
  const limit =
    mode === 'map-reduce'
      ? Math.max(1, Math.floor(input.mapConcurrency ?? MAP_CONCURRENCY))
      : 1;

  emit(
    'info',
    mode === 'map-reduce'
      ? `Large diff → map-reduce: ${input.diff.files.length} files in ${total} chunks (up to ${limit} in parallel)`
      : `Reviewing ${input.diff.files.length} changed file(s) in one pass`,
  );

  const scoped = input.intent !== undefined;
  type ChunkResult = {
    partial: ScopedReview;
    res: {
      tokensIn: number;
      tokensOut: number;
      costUsd: number | null;
      reasoningTokens: number | null;
      raw: string;
    };
  };
  // Set by the worker when the cancellation checkpoint throws; user intent wins
  // over any other chunk failure.
  const cancel: { hit: boolean; error?: unknown } = { hit: false };
  const checkpoint = (): void => {
    try {
      input.checkCancelled?.();
    } catch (error) {
      if (!cancel.hit) {
        cancel.hit = true;
        cancel.error = error;
      }
      throw error;
    }
  };

  // Output cap per call (D2): OpenRouter by default; an explicit override reaches any provider.
  const maxTokens =
    input.maxOutputTokens !== undefined
      ? Math.max(1, Math.floor(input.maxOutputTokens))
      : input.llm.id === 'openrouter'
        ? REVIEW_MAX_OUTPUT_TOKENS
        : undefined;

  /**
   * One structured call. A chunk cut off at the output cap whose output was almost all
   * hidden reasoning is retried ONCE with reasoning off; its first attempt's spend is
   * folded into the result or the rethrown error. Anything else rethrows untouched.
   */
  const completeWithRunawayRetry = async <T>(
    req: OpenRouterStructuredRequest<T>,
    label: string,
  ): Promise<StructuredResultWithReasoning<T>> => {
    try {
      const r = await input.llm.completeStructured<T>(req);
      return { ...r, reasoningTokens: reasoningTokensOf(r) };
    } catch (err) {
      if (!(err instanceof StructuredOutputError) || !isReasoningRunaway(err)) throw err;
      emit(
        'info',
        `${label}: output cap hit with ${err.reasoningTokens} reasoning tokens; retrying once with reasoning off`,
      );
      checkpoint();
      try {
        const retryReq: OpenRouterStructuredRequest<T> = { ...req, reasoning: REVIEW_REASONING_OFF };
        const r = await input.llm.completeStructured<T>(retryReq);
        return {
          ...r,
          tokensIn: err.tokensIn + r.tokensIn,
          tokensOut: err.tokensOut + r.tokensOut,
          costUsd: err.costUsd == null || r.costUsd == null ? null : err.costUsd + r.costUsd,
          reasoningTokens: sumReasoning(err.reasoningTokens, reasoningTokensOf(r)),
        };
      } catch (err2) {
        if (err2 instanceof StructuredOutputError) {
          // The FIRST attempt was the reasoning runaway, so decide the hint from it:
          // the folded ratio (r1+r2)/(out1+out2) can drop below the threshold when the
          // retry truncates with little reasoning, which would pick the wrong hint.
          const runawayHint =
            err2.finishReason === 'length'
              ? reviewReasoningRunawayHint(err.reasoningTokens ?? 0, err.tokensOut)
              : undefined;
          throw err2.with({
            tokensIn: err.tokensIn,
            tokensOut: err.tokensOut,
            costUsd: err.costUsd,
            reasoningTokens: err.reasoningTokens,
            ...(runawayHint ? { hint: runawayHint } : {}),
          });
        }
        throw err2;
      }
    }
  };

  const { results, errors } = await mapBounded<{ label: string; diffText: string }, ChunkResult>(
    chunks,
    limit,
    async (chunk, i): Promise<ChunkResult> => {
      // Cancellation checkpoint — stop before the next (expensive) LLM call.
      checkpoint();
      // '[k/N]' prefix only for the map-reduce path (chunks run interleaved). In
      // single-pass there is exactly one chunk (the whole diff) — don't mislabel it.
      const tag = `[${i + 1}/${total}]`;
      emit(
        'tool',
        mode === 'map-reduce' ? `map ${tag}: reviewing ${chunk.label}` : `Reviewing ${chunk.label} in one pass`,
        mode === 'map-reduce' ? { file: chunk.label, chunk: i + 1, of: total } : { file: chunk.label },
      );
      const a = assemblePrompt({ ...promptParts, diff: chunk.diffText });
      if (mode === 'single-pass') assembly = a.assembly;
      // With an intent the model also tags each finding's scope; without one the
      // request is exactly the plain Review schema (findings are tagged 'in' so the
      // rest of the pipeline is typed once; the tag is stripped before returning).
      let partial: ScopedReview;
      let res: ChunkResult['res'];
      if (scoped) {
        const req: OpenRouterStructuredRequest<ScopedReview> = {
          model: input.model,
          schema: ScopedReview,
          schemaName: 'ScopedReview',
          messages: a.messages,
          maxRetries,
          ...(maxTokens ? { maxTokens } : {}),
          ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        };
        const r = await completeWithRunawayRetry(req, mode === 'map-reduce' ? `map ${tag}` : chunk.label);
        partial = r.data;
        res = r;
      } else {
        const req: OpenRouterStructuredRequest<Review> = {
          model: input.model,
          schema: ReviewSchema,
          schemaName: 'Review',
          messages: a.messages,
          maxRetries,
          ...(maxTokens ? { maxTokens } : {}),
          ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        };
        const r = await completeWithRunawayRetry(req, mode === 'map-reduce' ? `map ${tag}` : chunk.label);
        partial = { ...r.data, findings: r.data.findings.map((f) => ({ ...f, scope: 'in' as const })) };
        res = r;
      }
      emit(
        'result',
        mode === 'map-reduce'
          ? `map ${tag} ${chunk.label}: ${partial.findings.length} candidate finding(s)`
          : `${chunk.label}: ${partial.findings.length} candidate finding(s)`,
      );
      return { partial, res };
    },
  );

  // Spend of the chunks that completed, in chunk order (cost: null = "no data").
  const done = results.filter((r): r is ChunkResult => r !== undefined);
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd: number | null = 0;
  // Diagnostic sum: null only if no chunk reported reasoning tokens.
  let reasoningTokens: number | null = null;
  for (const { res } of done) {
    tokensIn += res.tokensIn;
    tokensOut += res.tokensOut;
    costUsd = costUsd == null || res.costUsd == null ? null : costUsd + res.costUsd;
    reasoningTokens = sumReasoning(reasoningTokens, res.reasoningTokens);
  }

  // Failure policy: one failed chunk fails the run. Cancellation wins, else the
  // lowest-index failure. A structured failure keeps what the completed chunks cost.
  const first = errors[0];
  if (cancel.hit || first) {
    if (cancel.hit) throw cancel.error;
    const err = first?.error;
    if (err instanceof StructuredOutputError) {
      throw err.with({
        tokensIn,
        tokensOut,
        costUsd,
        reasoningTokens,
        // A hint set by the runaway retry (decided from the first attempt) wins.
        ...(err.finishReason === 'length' && err.hint === undefined
          ? {
              hint: isReasoningRunaway(err)
                ? reviewReasoningRunawayHint(err.reasoningTokens ?? 0, err.tokensOut)
                : REVIEW_TRUNCATION_HINT,
            }
          : {}),
      });
    }
    throw err;
  }

  // No error ⇒ every slot is filled; iterate in chunk order so the reduce and
  // `raw` do not depend on completion order.
  const partials = done.map((r) => r.partial);
  const raws = done.map((r) => r.res.raw);

  const merged = reduceReviews(partials);
  emit(
    'result',
    `Reduced to ${merged.findings.length} finding(s); verdict=${merged.verdict}, score=${merged.score}`,
  );

  // SHARED citation-grounding gate (the only post-step; not duplicated per strategy).
  const ground = groundFindings(merged.findings, input.diff);
  const grounding = groundingSummary(ground);
  for (const d of ground.dropped) {
    emit('info', `grounding dropped "${d.finding.title}": ${d.reason}`);
  }
  emit('result', `Citation grounding: ${grounding}`);

  // Scope filter — AFTER grounding (an ungrounded finding must never be kept as
  // a "serious signal"), BEFORE scoring. Disabled/absent → only strips the tag.
  const filtered = applyScopeFilter(ground.kept, { enabled: scoped && input.intent!.filter });
  const scopeFilter = scoped ? filtered.stats : null;
  if (scopeFilter?.applied) {
    emit(
      'info',
      `scope filter: ${scopeFilter.dropped} out-of-scope finding(s) dropped` +
        (scopeFilter.keptSerious
          ? `, 1 serious kept (${scopeFilter.keptSerious.severity} ${scopeFilter.keptSerious.category} ${scopeFilter.keptSerious.file}:${scopeFilter.keptSerious.start_line})`
          : ''),
    );
  }

  // Score is derived from the findings that SURVIVED grounding and the scope
  // filter (not the model's self-reported number) so the score, the findings
  // list, and the deterministic event always agree.
  return {
    review: { ...merged, findings: filtered.kept, score: scoreFromFindings(filtered.kept) },
    grounding,
    dropped: ground.dropped.map((d) => ({ finding: stripScopeTag(d.finding), reason: d.reason })),
    mode,
    assembly,
    chunks: chunks.map((c) => ({ label: c.label })),
    tokensIn,
    tokensOut,
    costUsd,
    reasoningTokens,
    raw: raws.join('\n---\n'),
    scopeFilter,
  };
}

function stripScopeTag(f: ScopedFinding): Finding {
  const { scope: _scope, ...rest } = f;
  return rest;
}
