import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeSlaStatus, type OpenPr } from './review-sla.js';

const NOW = '2026-01-15T10:00:00.000Z';

/** Fresh PR fixture per call, opened `hoursAgo` hours before the frozen clock. */
function makePr(hoursAgo: number, overrides: Partial<OpenPr> = {}): OpenPr {
  const openedAt = new Date(Date.parse(NOW) - hoursAgo * 60 * 60 * 1000).toISOString();
  return { number: 42, openedAt, reviewedAt: null, ...overrides };
}

describe('computeSlaStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reports an unreviewed PR well inside the SLA as on-track', () => {
    const report = computeSlaStatus(makePr(10));

    // 10h of a 24h SLA is under the 75% at-risk line, so the PR is on-track.
    expect(report.state).toBe('on-track');
    expect(report.hoursOpen).toBe(10);
    // The report identifies the PR, the due time is opened + 24h, and the check time is the frozen clock.
    expect(report.pr).toBe(42);
    expect(report.dueAt).toBe('2026-01-16T00:00:00.000Z');
    expect(report.checkedAt).toBe(NOW);
    // Each report carries a fresh UUID; its value is random, so only its shape is pinned.
    expect(report.reportId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it.each([
    { hoursAgo: 17.9, state: 'on-track' },
    { hoursAgo: 18, state: 'at-risk' },
    { hoursAgo: 23.9, state: 'at-risk' },
    { hoursAgo: 24, state: 'breached' },
    { hoursAgo: 30, state: 'breached' },
  ] as const)('classifies a PR open $hoursAgo h against a 24h SLA as $state', ({ hoursAgo, state }) => {
    // At-risk starts exactly at 75% of the SLA and breached exactly at 100%; both bounds are inclusive.
    expect(computeSlaStatus(makePr(hoursAgo)).state).toBe(state);
  });

  it('honours a custom SLA length for thresholds and due time', () => {
    const report = computeSlaStatus(makePr(6), 8);

    // 6h is exactly 75% of an 8h SLA, so the PR is at-risk and due 8h after opening.
    expect(report.state).toBe('at-risk');
    expect(report.dueAt).toBe('2026-01-15T12:00:00.000Z');
  });

  it('reports a reviewed PR as reviewed, measuring time up to the review even past the SLA', () => {
    const pr = makePr(48, { reviewedAt: '2026-01-14T16:00:00.000Z' });

    const report = computeSlaStatus(pr);

    // A review ends the clock: state is reviewed (not breached) and hours are counted to reviewedAt, not now.
    expect(report.state).toBe('reviewed');
    expect(report.hoursOpen).toBe(30);
  });

  it('rounds hoursOpen to one decimal place', () => {
    // Opened 1h 20m (1.333…h) before now.
    const pr = makePr(0, { openedAt: '2026-01-15T08:40:00.000Z' });

    // Fractional hours are rounded to a single decimal so reports stay readable.
    expect(computeSlaStatus(pr).hoursOpen).toBe(1.3);
  });

  it('throws on an unparseable openedAt', () => {
    const pr = makePr(0, { number: 7, openedAt: 'not-a-date' });

    // An invalid open time cannot yield an SLA, so it fails loudly naming the PR and the bad value.
    expect(() => computeSlaStatus(pr)).toThrow('PR #7: invalid openedAt "not-a-date"');
  });
});
