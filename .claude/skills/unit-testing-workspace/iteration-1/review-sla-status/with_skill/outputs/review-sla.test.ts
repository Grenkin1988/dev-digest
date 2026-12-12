import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeSlaStatus, type OpenPr } from './review-sla.js';

const NOW = '2026-01-15T10:00:00.000Z';
const HOUR_MS = 60 * 60 * 1000;

/** Fresh PR fixture opened `hoursAgo` hours before the frozen clock. */
function openPr(hoursAgo: number, overrides: Partial<OpenPr> = {}): OpenPr {
  return {
    number: 42,
    openedAt: new Date(Date.parse(NOW) - hoursAgo * HOUR_MS).toISOString(),
    reviewedAt: null,
    ...overrides,
  };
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
    const report = computeSlaStatus(openPr(5));

    // A PR open 5h of a 24h SLA is on track; due time is openedAt + 24h and the check is stamped with "now".
    expect(report.pr).toBe(42);
    expect(report.state).toBe('on-track');
    expect(report.hoursOpen).toBe(5);
    expect(report.dueAt).toBe('2026-01-16T05:00:00.000Z');
    expect(report.checkedAt).toBe(NOW);
  });

  it.each([
    { hoursAgo: 17.9, state: 'on-track' },
    { hoursAgo: 18, state: 'at-risk' },
    { hoursAgo: 23.9, state: 'at-risk' },
    { hoursAgo: 24, state: 'breached' },
    { hoursAgo: 30, state: 'breached' },
  ] as const)('classifies a PR open $hoursAgo h against a 24h SLA as $state', ({ hoursAgo, state }) => {
    // At-risk starts at exactly 75% of the SLA and breached at exactly 100% (both inclusive).
    expect(computeSlaStatus(openPr(hoursAgo)).state).toBe(state);
  });

  it('applies the at-risk and breach thresholds to a custom SLA length', () => {
    // With an 8h SLA, 6h (75%) is at-risk and 8h is breached, and the due time moves to openedAt + 8h.
    expect(computeSlaStatus(openPr(6), 8).state).toBe('at-risk');
    expect(computeSlaStatus(openPr(8), 8).state).toBe('breached');
    expect(computeSlaStatus(openPr(8), 8).dueAt).toBe(NOW);
  });

  it('marks a reviewed PR as reviewed and measures time up to the review, not up to now', () => {
    const pr = openPr(48, { reviewedAt: new Date(Date.parse(NOW) - 18 * HOUR_MS).toISOString() });

    const report = computeSlaStatus(pr);

    // A reviewed PR is never breached even if it is old: the clock stopped at review time (30h open).
    expect(report.state).toBe('reviewed');
    expect(report.hoursOpen).toBe(30);
  });

  it('rounds hoursOpen to one decimal place', () => {
    // 90 minutes plus a few seconds reads as 1.5h rather than a long fraction.
    expect(computeSlaStatus(openPr(1.5 + 10 / 3600)).hoursOpen).toBe(1.5);
  });

  it('rejects a PR whose openedAt is not a valid date', () => {
    // An unparseable openedAt cannot yield a due time, so the call fails naming the PR and the bad value.
    expect(() => computeSlaStatus(openPr(1, { openedAt: 'not-a-date' }))).toThrow(
      'PR #42: invalid openedAt "not-a-date"',
    );
  });

  it('gives every report its own id', () => {
    const first = computeSlaStatus(openPr(1));
    const second = computeSlaStatus(openPr(1));

    // Each check is a distinct report, so ids are UUIDs and never repeat across calls.
    expect(first.reportId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(second.reportId).not.toBe(first.reportId);
  });
});
