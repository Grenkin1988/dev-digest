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
      { hours: 24, state: 'breached' }, // inclusive
      { hours: 100, state: 'breached' },
    ] as const)('$hours h open -> $state', ({ hours, state }) => {
      const report = computeSlaStatus(pr({ openedAt: hoursAgo(hours) }));
      expect(report.state).toBe(state);
      expect(report.hoursOpen).toBe(hours);
    });

    it('classifies on the rounded hoursOpen (23.96h rounds to 24.0 -> breached)', () => {
      const report = computeSlaStatus(pr({ openedAt: hoursAgo(23.96) }));
      expect(report.hoursOpen).toBe(24);
      expect(report.state).toBe('breached');
    });
  });

  describe('custom slaHours', () => {
    it.each([
      { hours: 2.9, state: 'on-track' },
      { hours: 3, state: 'at-risk' },
      { hours: 4, state: 'breached' },
    ] as const)('4h SLA, $hours h open -> $state', ({ hours, state }) => {
      expect(computeSlaStatus(pr({ openedAt: hoursAgo(hours) }), 4).state).toBe(state);
    });

    it('computes dueAt from openedAt + slaHours', () => {
      const report = computeSlaStatus(pr({ openedAt: '2026-03-10T00:00:00.000Z' }), 8);
      expect(report.dueAt).toBe('2026-03-10T08:00:00.000Z');
    });
  });

  describe('reviewed PRs', () => {
    it('is reviewed even if review happened after the SLA, measuring hours until review', () => {
      const report = computeSlaStatus(
        pr({ openedAt: hoursAgo(50), reviewedAt: hoursAgo(20) }),
      );
      expect(report.state).toBe('reviewed');
      expect(report.hoursOpen).toBe(30);
    });

    it('is reviewed when reviewed well within the SLA', () => {
      const report = computeSlaStatus(
        pr({ openedAt: hoursAgo(5), reviewedAt: hoursAgo(4.5) }),
      );
      expect(report.state).toBe('reviewed');
      expect(report.hoursOpen).toBe(0.5);
    });
  });

  describe('report fields', () => {
    it('echoes the PR number and stamps checkedAt with the current time', () => {
      const report = computeSlaStatus(pr({ number: 7, openedAt: '2026-03-10T00:00:00.000Z' }));
      expect(report.pr).toBe(7);
      expect(report.checkedAt).toBe(NOW.toISOString());
      expect(report.dueAt).toBe('2026-03-11T00:00:00.000Z');
    });

    it('rounds hoursOpen to one decimal place', () => {
      // 1h 20m = 1.333... h
      const report = computeSlaStatus(pr({ openedAt: hoursAgo(1 + 20 / 60) }));
      expect(report.hoursOpen).toBe(1.3);
    });

    it('generates a unique UUID reportId per call', () => {
      const a = computeSlaStatus(pr());
      const b = computeSlaStatus(pr());
      expect(a.reportId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(a.reportId).not.toBe(b.reportId);
    });

    it('accepts non-UTC ISO offsets in openedAt', () => {
      // 2026-03-10T07:00-05:00 == 12:00Z == NOW
      const report = computeSlaStatus(pr({ openedAt: '2026-03-10T07:00:00-05:00' }));
      expect(report.hoursOpen).toBe(0);
      expect(report.dueAt).toBe('2026-03-11T12:00:00.000Z');
    });
  });

  describe('invalid input', () => {
    it.each(['', 'not-a-date', '2026-13-45'])('throws on invalid openedAt %j', (openedAt) => {
      expect(() => computeSlaStatus(pr({ number: 9, openedAt }))).toThrow(
        `PR #9: invalid openedAt "${openedAt}"`,
      );
    });
  });
});
