/** Constants for the brief module (domain ring: no I/O, no env). */

/** The `risk_brief` feature id in the FEATURE_MODELS registry. */
export const BRIEF_FEATURE = 'risk_brief' as const;

/** Estimated-token budget of the whole brief prompt (system + user content). */
export const BRIEF_BUDGET_TOKENS = 8_000;

/** Output cap of the single brief model request. */
export const BRIEF_MAX_OUTPUT_TOKENS = 2_000;

/** Blast callers sent to the model: in total and per changed symbol (Q24). */
export const MAX_BLAST_CALLERS = 50;
export const MAX_BLAST_CALLERS_PER_SYMBOL = 10;

/** One info line per generation (kinds, refs and numbers only). */
export const LOG_MSG_GENERATED = 'brief: generated';
