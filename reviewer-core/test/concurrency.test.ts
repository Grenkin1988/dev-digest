/**
 * Bounded-parallel limiter (`review/concurrency.ts`): only promises, no timers.
 */
import { describe, it, expect } from 'vitest';
import { mapBounded, MAP_CONCURRENCY } from '../src/index.js';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
/** Let queued microtasks (worker continuations) run. */
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe('mapBounded', () => {
  it('MAP_CONCURRENCY is 3', () => {
    expect(MAP_CONCURRENCY).toBe(3);
  });

  it('never has more than `limit` items in flight', async () => {
    const limit = 3;
    const gates = Array.from({ length: 8 }, () => deferred<number>());
    let inFlight = 0;
    let peak = 0;
    const started: number[] = [];

    const run = mapBounded([0, 1, 2, 3, 4, 5, 6, 7], limit, async (_item, i) => {
      started.push(i);
      inFlight++;
      peak = Math.max(peak, inFlight);
      try {
        return await gates[i]!.promise;
      } finally {
        inFlight--;
      }
    });

    await tick();
    expect(started).toEqual([0, 1, 2]);
    // Finishing one frees exactly one slot.
    gates[0]!.resolve(0);
    await tick();
    expect(started).toEqual([0, 1, 2, 3]);
    for (let i = 1; i < 8; i++) {
      gates[i]!.resolve(i);
      await tick();
    }
    const { results, errors } = await run;
    expect(peak).toBe(limit);
    expect(errors).toEqual([]);
    expect(results).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('returns results by index even when items finish in reverse order', async () => {
    const gates = [deferred<string>(), deferred<string>(), deferred<string>()];
    const run = mapBounded(['a', 'b', 'c'], 3, (_item, i) => gates[i]!.promise);
    await tick();
    gates[2]!.resolve('third');
    await tick();
    gates[1]!.resolve('second');
    await tick();
    gates[0]!.resolve('first');
    const { results, errors } = await run;
    expect(results).toEqual(['first', 'second', 'third']);
    expect(errors).toEqual([]);
  });

  it('after the first error starts nothing new, but lets in-flight items settle', async () => {
    const gates = Array.from({ length: 6 }, () => deferred<string>());
    const started: number[] = [];
    const run = mapBounded([0, 1, 2, 3, 4, 5], 2, (_item, i) => {
      started.push(i);
      return gates[i]!.promise;
    });
    await tick();
    expect(started).toEqual([0, 1]);

    const boom = new Error('boom');
    gates[0]!.reject(boom);
    await tick();
    // Item 1 is still in flight: the run has not resolved and nothing new started.
    expect(started).toEqual([0, 1]);
    let settled = false;
    void run.then(() => {
      settled = true;
    });
    await tick();
    expect(settled).toBe(false);

    gates[1]!.resolve('ok-1');
    const { results, errors } = await run;
    expect(started).toEqual([0, 1]);
    expect(results[1]).toBe('ok-1');
    expect(results[0]).toBeUndefined();
    expect(results.slice(2)).toEqual([undefined, undefined, undefined, undefined]);
    expect(errors).toEqual([{ index: 0, error: boom }]);
  });

  it('never rejects: errors are returned, sorted by index', async () => {
    const e0 = new Error('e0');
    const e1 = new Error('e1');
    const gates = [deferred<number>(), deferred<number>()];
    const run = mapBounded([0, 1], 2, (_item, i) => gates[i]!.promise);
    await tick();
    gates[1]!.reject(e1);
    gates[0]!.reject(e0);
    await expect(run).resolves.toEqual({
      results: [undefined, undefined],
      errors: [
        { index: 0, error: e0 },
        { index: 1, error: e1 },
      ],
    });
  });

  it('handles an empty list and clamps a non-positive limit to 1', async () => {
    await expect(mapBounded([], 3, async () => 1)).resolves.toEqual({ results: [], errors: [] });
    let inFlight = 0;
    let peak = 0;
    const { results } = await mapBounded([1, 2, 3], 0, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await tick();
      inFlight--;
      return n * 2;
    });
    expect(peak).toBe(1);
    expect(results).toEqual([2, 4, 6]);
  });
});
