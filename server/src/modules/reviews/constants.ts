/**
 * Review module constants.
 */

/**
 * Studio review strategy. 'single-pass' = send the WHOLE diff in ONE LLM call.
 * We deliberately do NOT use 'auto'/map-reduce by default: map-reduce batches
 * files into chunks of up to MAP_CHUNK_MAX_LINES (reviewer-core) and runs a few
 * chunks in parallel, but one failing chunk still fails the entire run, and it
 * is unnecessary — the whole diff already fits the model's context. The server
 * mirrors no engine default; it passes no chunk/concurrency override.
 */
export const REVIEW_STRATEGY = 'single-pass' as const;
