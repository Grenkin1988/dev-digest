import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeSlaStatus, type OpenPr } from './review-sla.js';

const NOW = new Date('2026-03-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

/** ISO timestamp `hours` before the fixed NOW. */
function hoursAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * HOUR_MS).toISOString();
}

function pr(overrides: Partial<OpenPr> = {}): OpenPr {
  return { number: 42, openedAt: hoursAgo(1), reviewedAt: null, ...overrides };
}

describe('computeSlaStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('state for unreviewed PRs (default 24h SLA)', () => {
    it.each([
      { hours: 0, state: 'on-track' },
      { hours: 17.9, state: 'on-track' },
      { hours: 18, state: 'at-risk' }, // 75% of 24h, inclusive
      { hours: 23.9, state: 'at-risk' },
      { hours: 24, state: 'breached' }, // exactly at SLA, inclusive
      { hours: 100, state: 'breached' },
    ])('$hours h open -> $state', ({ hours, state }) => {
      const report = computeSlaStatus(pr({ openedAt: hoursAgo(hours) }));
      expect(report.state).toBe(state);
      expect(report.hoursOpen).toBe(hours);
    });
  });

  it('honours a custom slaHours for thresholds and dueAt', () => {
    const openedAt = hoursAgo(6);
    // 75% of 8h = 6h -> at-risk
    expect(computeSlaStatus(pr({ openedAt }), 8).state).toBe('at-risk');
    expect(computeSlaStatus(pr({ openedAt }), 8).dueAt).toBe(hoursAgo(-2));
    expect(computeSlaStatus(pr({ openedAt }), 4).state).toBe('breached');
    expect(computeSlaStatus(pr({ openedAt }), 48).state).toBe('on-track');
  });

  describe('reviewed PRs', () => {
    it('is "reviewed" and measures hoursOpen up to reviewedAt, not now', () => {
      const report = computeSlaStatus(
        pr({ openedAt: hoursAgo(10), reviewedAt: hoursAgo(7) }),
      );
      expect(report.state).toBe('reviewed');
      expect(report.hoursOpen).toBe(3);
    });

    it('is "reviewed" even when the review came after the SLA', () => {
      const report = computeSlaStatus(
        pr({ openedAt: hoursAgo(50), reviewedAt: hoursAgo(1) }),
      );
      expect(report.state).toBe('reviewed');
      expect(report.hoursOpen).toBe(49);
    });
  });

  it('rounds hoursOpen to one decimal place', () => {
    // 1h 20m = 1.333.. h -> 1.3
    const openedAt = new Date(NOW.getTime() - 80 * 60 * 1000).toISOString();
    expect(computeSlaStatus(pr({ openedAt })).hoursOpen).toBe(1.3);
    // 1h 57m = 1.95 h -> 2 (rounds half up)
    const openedAt2 = new Date(NOW.getTime() - 117 * 60 * 1000).toISOString();
    expect(computeSlaStatus(pr({ openedAt: openedAt2 })).hoursOpen).toBe(2);
  });

  it('fills the report fields', () => {
    const openedAt = '2026-03-10T09:00:00.000Z';
    const report = computeSlaStatus(pr({ number: 7, openedAt }));

    expect(report).toEqual({
      reportId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
      pr: 7,
      state: 'on-track',
      hoursOpen: 3,
      dueAt: '2026-03-11T09:00:00.000Z',
      checkedAt: NOW.toISOString(),
    });
  });

  it('normalises a non-UTC openedAt into an ISO UTC dueAt', () => {
    const report = computeSlaStatus(pr({ openedAt: '2026-03-10T10:00:00+02:00' }));
    expect(report.dueAt).toBe('2026-03-11T08:00:00.000Z');
    expect(report.hoursOpen).toBe(4);
  });

  it('generates a fresh reportId per call', () => {
    const input = pr();
    expect(computeSlaStatus(input).reportId).not.toBe(computeSlaStatus(input).reportId);
  });

  it.each(['', 'not-a-date', '2026-13-45T00:00:00Z'])(
    'throws on invalid openedAt %j, naming the PR',
    (openedAt) => {
      expect(() => computeSlaStatus(pr({ number: 99, openedAt }))).toThrow(
        `PR #99: invalid openedAt "${openedAt}"`,
      );
    },
  );
});
