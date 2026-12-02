/**
 * Bounded-parallel map with no dependency and no timers: only promises, so the
 * engine stays pure (its sole I/O is the injected LLMProvider).
 */

/**
 * Max map chunks in flight. Keeps provider rate limits and spend bursts low.
 * Agents already run sequentially per review, so this is the TOTAL number of
 * concurrent LLM calls.
 */
export const MAP_CONCURRENCY = 3;

export interface BoundedResult<R> {
  /** Result per input index; `undefined` for items that failed or never started. */
  results: (R | undefined)[];
  /** Failures, sorted by index. */
  errors: { index: number; error: unknown }[];
}

/**
 * Runs `worker` over `items` with at most `limit` in flight. Results are written
 * by index, so the output order never depends on completion order. After the
 * first error no new item starts; items already started are awaited. Never
 * rejects: errors are returned.
 */
export async function mapBounded<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<BoundedResult<R>> {
  const results: (R | undefined)[] = new Array<R | undefined>(items.length).fill(undefined);
  const errors: { index: number; error: unknown }[] = [];
  let next = 0;
  let stopped = false;

  const run = async (): Promise<void> => {
    while (!stopped && next < items.length) {
      const index = next++;
      try {
        results[index] = await worker(items[index] as T, index);
      } catch (error) {
        errors.push({ index, error });
        stopped = true;
      }
    }
  };

  const workers = Math.max(1, Math.min(Math.floor(limit), items.length));
  await Promise.all(Array.from({ length: workers }, run));
  errors.sort((a, b) => a.index - b.index);
  return { results, errors };
}
