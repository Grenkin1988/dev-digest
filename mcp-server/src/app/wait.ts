/**
 * Waits for one agent run by polling the PR's run history
 * (GET /pulls/:id/runs). Never cancels the run: on timeout it just reports
 * "running" and the run keeps going server-side.
 */
import type { RunInfo } from '../domain/types.js';
import type { ApiPort, Sleep } from './ports.js';

export type WaitOutcome =
  | { status: 'done' | 'failed' | 'cancelled'; run: RunInfo; waitedMs: number }
  | { status: 'running'; run: RunInfo | undefined; waitedMs: number }
  | { status: 'missing'; waitedMs: number };

export interface WaitOptions {
  timeoutMs: number;
  intervalMs: number;
  sleep: Sleep;
  now: () => number;
  signal?: AbortSignal;
}

const TERMINAL = new Set(['done', 'failed', 'cancelled']);

export async function waitForRun(
  api: Pick<ApiPort, 'listRuns'>,
  prId: string,
  runId: string,
  opts: WaitOptions,
): Promise<WaitOutcome> {
  const start = opts.now();
  let missedOnce = false;

  for (;;) {
    const runs = await api.listRuns(prId, opts.signal);
    const run = runs.find((r) => r.run_id === runId);
    const waitedMs = opts.now() - start;

    if (!run) {
      // Tolerate one miss (the row may not be visible yet), then give up.
      if (missedOnce) return { status: 'missing', waitedMs };
      missedOnce = true;
    } else if (run.status && TERMINAL.has(run.status)) {
      return { status: run.status as 'done' | 'failed' | 'cancelled', run, waitedMs };
    }

    if (waitedMs >= opts.timeoutMs) return { status: 'running', run, waitedMs };
    await opts.sleep(Math.min(opts.intervalMs, opts.timeoutMs - waitedMs), opts.signal);
  }
}
