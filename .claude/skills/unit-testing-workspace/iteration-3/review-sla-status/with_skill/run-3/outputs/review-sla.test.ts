import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeSlaStatus, type OpenPr } from './review-sla.js';

const NOW = '2026-01-15T10:00:00.000Z';

/** Fresh PR fixture per test; `hoursAgo` is measured back from the frozen clock. */
function openPr(hoursAgo: number, overrides: Partial<OpenPr> = {}): OpenPr {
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
    const report = computeSlaStatus(openPr(5));

    // 5h into a 24h SLA is under the 75% warning line, so the PR is on track.
    expect(report.state).toBe('on-track');
    expect(report.pr).toBe(42);
    expect(report.hoursOpen).toBe(5);
    // The deadline is opening time plus the default 24h SLA.
    expect(report.dueAt).toBe('2026-01-16T05:00:00.000Z');
    // The check is stamped with the (frozen) current time.
    expect(report.checkedAt).toBe(NOW);
    // Each report gets a random UUID id; only its shape is stable.
    expect(report.reportId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it.each([
    { hoursAgo: 17.9, state: 'on-track' },
    { hoursAgo: 18, state: 'at-risk' },
    { hoursAgo: 23.9, state: 'at-risk' },
    { hoursAgo: 24, state: 'breached' },
    { hoursAgo: 30, state: 'breached' },
  ] as const)('classifies an unreviewed PR open $hoursAgo h as $state', ({ hoursAgo, state }) => {
    // At-risk starts exactly at 75% of the SLA and breached exactly at 100% (inclusive bounds).
    expect(computeSlaStatus(openPr(hoursAgo)).state).toBe(state);
  });

  it('scales the thresholds and due date to a custom SLA', () => {
    const report = computeSlaStatus(openPr(6), 8);

    // 6h is exactly 75% of an 8h SLA, so the PR is at risk rather than on track.
    expect(report.state).toBe('at-risk');
    // The deadline follows the custom SLA, not the 24h default.
    expect(report.dueAt).toBe('2026-01-15T12:00:00.000Z');
  });

  it('marks a reviewed PR as reviewed and measures time until the review, even past the SLA', () => {
    const pr = openPr(48, { reviewedAt: '2026-01-14T14:00:00.000Z' });
    const report = computeSlaStatus(pr);

    // A reviewed PR is never breached: review status wins over elapsed time.
    expect(report.state).toBe('reviewed');
    // Hours open stop at the review time (10:00 -> 14:00 next day = 28h), not at "now".
    expect(report.hoursOpen).toBe(28);
  });

  it('rounds hours open to one decimal place', () => {
    // 1h 20m = 1.333...h
    const report = computeSlaStatus(openPr(4 / 3));

    // Fractional hours are rounded to a single decimal for display.
    expect(report.hoursOpen).toBe(1.3);
  });

  it('throws on an unparseable openedAt', () => {
    const pr = openPr(1, { openedAt: 'not-a-date' });

    // Garbage input fails loudly, naming the PR and the bad value, instead of producing NaN hours.
    expect(() => computeSlaStatus(pr)).toThrow('PR #42: invalid openedAt "not-a-date"');
  });
});
