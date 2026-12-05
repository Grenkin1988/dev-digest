/**
 * @devdigest/reviewer-core — the review engine.
 *
 * Pure review logic shared by the server (local reviews in the studio) and the
 * agent-runner (CI). NO database, GitHub, or filesystem access; the only side
 * effect is an LLM call through an INJECTED LLMProvider (so it is mock-testable).
 *
 * Consumers wire it via a tsconfig path alias (`@devdigest/reviewer-core` →
 * `../reviewer-core/src`) and consume the TypeScript source directly (tsx in
 * dev, vitest in tests, @vercel/ncc bundle in the runner). The package itself
 * never emits JS — its `build` is a type-check.
 */

// Prompt assembly + prompt-injection hardening.
export {
  assemblePrompt,
  wrapUntrusted,
  type PromptParts,
  type ProjectContextDoc,
  type AssembledPrompt,
} from './prompt.js';

// Citation grounding — the mandatory mechanical gate for diff findings.
export { groundFindings, groundingSummary, type GroundingResult } from './grounding.js';

// Structured-output helpers (Zod → JSON Schema + parse-with-repair).
export {
  toJsonSchema,
  extractJson,
  parseWithRepair,
  StructuredOutputError,
  reasoningTokensOf,
  type JsonSchema,
  type ParseResult,
  type OpenRouterReasoning,
  type OpenRouterStructuredRequest,
  type StructuredResultWithReasoning,
} from './llm/structured.js';

// Map-reduce helpers (reduce partials, slice a file's diff).
export { reduceReviews, sliceDiff } from './review/reduce.js';

// Map-reduce batching: chunk planner + bounded-parallel limiter.
export {
  planMapChunks,
  MAP_CHUNK_MAX_LINES,
  MAP_CHUNK_MAX_FILES,
  MAP_LABEL_MAX_PATHS,
  type MapChunk,
  type PlanMapChunksOptions,
} from './review/chunks.js';
export { mapBounded, MAP_CONCURRENCY, type BoundedResult } from './review/concurrency.js';

// The engine entry point: given (diff + resolved agent inputs + LLM) → grounded Review.
export {
  reviewPullRequest,
  DEFAULT_MAP_THRESHOLD_LINES,
  DEFAULT_REVIEW_MAX_RETRIES,
  REVIEW_TRUNCATION_HINT,
  REVIEW_MAX_OUTPUT_TOKENS,
  REASONING_RUNAWAY_RATIO,
  REVIEW_REASONING_OFF,
  reviewReasoningRunawayHint,
  type ReviewInput,
  type ReviewOutcome,
  type ReviewEvent,
  type ReviewStrategy,
  type ReviewMode,
} from './review/run.js';

// Output: grounded Review → GitHubReviewPayload (body + inline comments + event).
export {
  toReviewPayload,
  gateTriggered,
  countBlockers,
  type ToReviewOptions,
} from './output/to-review.js';

// The single OpenAI-compatible structured provider (OpenRouter), shared by the
// CI runner and the server's openrouter path. Owns session grouping + guards.
export {
  OpenRouterProvider,
  OPENROUTER_STRUCTURED_REASONING,
  type OpenRouterProviderOptions,
} from './llm/openrouter.js';

// Intent Layer: quarantined classifier + scope tagging/filter.
export { buildIntentPrompt } from './intent/prompt.js';
export {
  classifyIntent,
  clampIntent,
  type ClassifyIntentInput,
  type ClassifyIntentResult,
} from './intent/classify.js';
export {
  IntentClassifierOutput,
  type IntentPromptInput,
  type IntentIssueInput,
  type IntentDocInput,
  type IntentCommitInput,
  type IntentFileInput,
  type ReviewIntent,
} from './intent/types.js';
// PR brief: prompt, budget fit, grounding, one structured call.
export { buildBriefPrompt } from './brief/prompt.js';
export { fitBriefPrompt, type BriefFitResult } from './brief/fit.js';
export { groundBrief, BriefOutputError } from './brief/ground.js';
export {
  generateBrief,
  type GenerateBriefInput,
  type GenerateBriefResult,
} from './brief/generate.js';
export {
  BriefModelOutput,
  type BriefPromptInput,
  type BriefIssueInput,
  type BriefDocInput,
  type BriefFileInput,
  type BriefIntentInput,
  type BriefBlastInput,
  type BriefFitInput,
  type BriefFitInputKind,
  type BriefGroundFacts,
  type GroundedBrief,
  type GroundedBriefRisk,
  type GroundedBriefRef,
  type GroundedBriefFocus,
} from './brief/types.js';
export { MAX_RISKS, MAX_FOCUS, SUMMARY_MAX_CHARS } from './brief/constants.js';
export {
  applyScopeFilter,
  isSerious,
  ScopedFinding,
  ScopedReview,
  type ScopeFilterStats,
  type ScopeFilterResult,
} from './review/scope.js';
