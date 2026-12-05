/** Constants for the brief module (domain ring: no I/O, no env). */

/** The `risk_brief` feature id in the FEATURE_MODELS registry. */
export const BRIEF_FEATURE = 'risk_brief' as const;

/** Estimated-token budget of the whole brief prompt (system + user content). */
export const BRIEF_BUDGET_TOKENS = 8_000;

/**
 * Output cap of the single brief model request. It must leave room for reasoning:
 * OpenRouter structured calls default to `reasoning.effort: 'medium'`
 * (`OPENROUTER_STRUCTURED_REASONING`), which spends about half of `max_tokens` on
 * budget-based models and more on effort-based ones, from the same cap as the JSON.
 * 2,000 was cut off (`finish_reason=length`, 502) before the ~1-2k-token JSON was written.
 */
export const BRIEF_MAX_OUTPUT_TOKENS = 8_000;

/** Blast callers sent to the model: in total and per changed symbol (Q24). */
export const MAX_BLAST_CALLERS = 50;
export const MAX_BLAST_CALLERS_PER_SYMBOL = 10;

/** One info line per generation (kinds, refs and numbers only). */
export const LOG_MSG_GENERATED = 'brief: generated';
