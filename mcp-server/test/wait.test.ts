import { describe, expect, it, vi } from 'vitest';
import { waitForRun } from '../src/app/wait.js';
import type { RunInfo } from '../src/domain/types.js';
import { fakeClock, run, RUN_ID } from './helpers.js';

const seq = (...statuses: (RunInfo | undefined)[]) => {
  let i = 0;
  const listRuns = vi.fn(async () => {
    const r = statuses[Math.min(i, statuses.length - 1)];
    i += 1;
    return r ? [r] : [];
  });
  return { listRuns };
};

const opts = (clock = fakeClock(), timeoutMs = 9000) => ({ timeoutMs, intervalMs: 3000, sleep: clock.sleep, now: clock.now });

describe('waitForRun', () => {
  it('returns done after N polls', async () => {
    const api = seq(run({ status: 'running' }), run({ status: 'running' }), run({ status: 'done' }));
    const clock = fakeClock();
    const out = await waitForRun(api, 'p', RUN_ID, opts(clock));
    expect(out.status).toBe('done');
    expect(api.listRuns).toHaveBeenCalledTimes(3);
    expect(clock.sleeps).toEqual([3000, 3000]);
  });

  it('reports running at exactly the timeout', async () => {
    const api = seq(run({ status: 'running' }));
    const clock = fakeClock();
    const out = await waitForRun(api, 'p', RUN_ID, opts(clock, 9000));
    expect(out).toMatchObject({ status: 'running', waitedMs: 9000 });
    expect(clock.sleeps).toEqual([3000, 3000, 3000]);
    expect(api.listRuns).toHaveBeenCalledTimes(4);
  });

  it('caps the last sleep so it never overshoots the timeout', async () => {
    const api = seq(run({ status: 'running' }));
    const clock = fakeClock();
    const out = await waitForRun(api, 'p', RUN_ID, { ...opts(clock, 7000) });
    expect(out.status).toBe('running');
    expect(clock.sleeps).toEqual([3000, 3000, 1000]);
  });

  it.each(['failed', 'cancelled'] as const)('passes %s through', async (status) => {
    const api = seq(run({ status, error: 'boom' }));
    const out = await waitForRun(api, 'p', RUN_ID, opts());
    expect(out.status).toBe(status);
    if (out.status === status) expect(out.run.error).toBe('boom');
  });

  it('tolerates one missing poll, then reports missing', async () => {
    const api = seq(undefined);
    const out = await waitForRun(api, 'p', RUN_ID, opts());
    expect(out.status).toBe('missing');
    expect(api.listRuns).toHaveBeenCalledTimes(2);
  });

  it('a run that appears after one miss is followed normally', async () => {
    const api = seq(undefined, run({ status: 'done' }));
    expect((await waitForRun(api, 'p', RUN_ID, opts())).status).toBe('done');
  });

  it('abort stops polling', async () => {
    const ctl = new AbortController();
    const api = seq(run({ status: 'running' }));
    const clock = fakeClock();
    const sleep = vi.fn(async (ms: number, signal?: AbortSignal) => {
      ctl.abort();
      return clock.sleep(ms, signal);
    });
    await expect(
      waitForRun(api, 'p', RUN_ID, { timeoutMs: 60000, intervalMs: 3000, sleep, now: clock.now, signal: ctl.signal }),
    ).rejects.toThrow('aborted');
    expect(api.listRuns).toHaveBeenCalledTimes(1);
  });

  it('only ever calls listRuns (never cancels)', async () => {
    const api = { ...seq(run({ status: 'running' })) };
    await waitForRun(api, 'p', RUN_ID, opts());
    expect(Object.keys(api)).toEqual(['listRuns']);
  });
});
