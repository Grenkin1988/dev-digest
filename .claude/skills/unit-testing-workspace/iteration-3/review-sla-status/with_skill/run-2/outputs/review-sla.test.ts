import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeSlaStatus, type OpenPr } from './review-sla.js';

const NOW = '2026-01-15T10:00:00.000Z';

function makePr(overrides: Partial<OpenPr> = {}): OpenPr {
  return { number: 42, openedAt: '2026-01-15T00:00:00.000Z', reviewedAt: null, ...overrides };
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

  it('reports an unreviewed PR opened 10h ago as on-track with due date and check time', () => {
    const report = computeSlaStatus(makePr());

    // 10 hours of a 24h SLA is well under the 75% warning line, so the PR is on track.
    expect(report.state).toBe('on-track');
    expect(report.hoursOpen).toBe(10);
    expect(report.pr).toBe(42);
    // The deadline is openedAt + 24h and the check is stamped with the frozen clock.
    expect(report.dueAt).toBe('2026-01-16T00:00:00.000Z');
    expect(report.checkedAt).toBe(NOW);
    // Each report gets a fresh UUID id (value is random, so only its shape is pinned).
    expect(report.reportId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('switches from on-track to at-risk exactly at 75% of the SLA', () => {
    const justBefore = computeSlaStatus(makePr({ openedAt: '2026-01-14T16:06:00.000Z' })); // 17.9h
    const atThreshold = computeSlaStatus(makePr({ openedAt: '2026-01-14T16:00:00.000Z' })); // 18h

    // Just under 18h of 24h is still on track; reaching 18h (75%) flips the PR to at-risk.
    expect(justBefore.hoursOpen).toBe(17.9);
    expect(justBefore.state).toBe('on-track');
    expect(atThreshold.hoursOpen).toBe(18);
    expect(atThreshold.state).toBe('at-risk');
  });

  it('marks an unreviewed PR as breached once hoursOpen reaches the SLA', () => {
    const atSla = computeSlaStatus(makePr({ openedAt: '2026-01-14T10:00:00.000Z' })); // 24h
    const later = computeSlaStatus(makePr({ openedAt: '2026-01-13T10:00:00.000Z' })); // 48h

    // Hitting the SLA exactly already counts as a breach, as does going past it.
    expect(atSla.state).toBe('breached');
    expect(later.state).toBe('breached');
    expect(later.hoursOpen).toBe(48);
  });

  it('honours a custom SLA length for thresholds and due date', () => {
    const report = computeSlaStatus(makePr({ openedAt: '2026-01-15T04:00:00.000Z' }), 8); // 6h of 8h

    // 6h is exactly 75% of an 8h SLA, so the PR is at-risk and due 8h after opening.
    expect(report.state).toBe('at-risk');
    expect(report.dueAt).toBe('2026-01-15T12:00:00.000Z');
  });

  it('reports a reviewed PR as reviewed and measures time until review, even if late', () => {
    const report = computeSlaStatus(
      makePr({ openedAt: '2026-01-13T00:00:00.000Z', reviewedAt: '2026-01-14T06:00:00.000Z' }),
    );

    // A reviewed PR is never breached: state is reviewed and hoursOpen stops at the review time (30h), not now.
    expect(report.state).toBe('reviewed');
    expect(report.hoursOpen).toBe(30);
  });

  it('rounds hoursOpen to one decimal place', () => {
    const report = computeSlaStatus(makePr({ openedAt: '2026-01-15T08:52:00.000Z' })); // 1h08m = 1.133h

    // Fractional hours are rounded to tenths so reports stay readable.
    expect(report.hoursOpen).toBe(1.1);
  });

  it('throws a descriptive error when openedAt is not a valid date', () => {
    // An unparseable openedAt is rejected with the PR number and bad value, instead of yielding NaN hours.
    expect(() => computeSlaStatus(makePr({ openedAt: 'not-a-date' }))).toThrow(
      'PR #42: invalid openedAt "not-a-date"',
    );
  });
});
