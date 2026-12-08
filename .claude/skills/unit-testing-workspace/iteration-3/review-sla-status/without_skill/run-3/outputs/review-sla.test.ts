import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeSlaStatus, type OpenPr } from './review-sla.js';

const NOW = new Date('2026-03-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

function hoursAgo(h: number): string {
  return new Date(NOW.getTime() - h * HOUR_MS).toISOString();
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

  describe('unreviewed PRs (default 24h SLA)', () => {
    it('is on-track well inside the SLA', () => {
      const report = computeSlaStatus(pr({ openedAt: hoursAgo(2) }));
      expect(report.state).toBe('on-track');
      expect(report.hoursOpen).toBe(2);
    });

    it('is on-track just below the 75% threshold', () => {
      expect(computeSlaStatus(pr({ openedAt: hoursAgo(17.9) })).state).toBe('on-track');
    });

    it('is at-risk exactly at 75% of the SLA', () => {
      expect(computeSlaStatus(pr({ openedAt: hoursAgo(18) })).state).toBe('at-risk');
    });

    it('is at-risk just below the SLA', () => {
      expect(computeSlaStatus(pr({ openedAt: hoursAgo(23.9) })).state).toBe('at-risk');
    });

    it('is breached exactly at the SLA', () => {
      expect(computeSlaStatus(pr({ openedAt: hoursAgo(24) })).state).toBe('breached');
    });

    it('is breached past the SLA', () => {
      const report = computeSlaStatus(pr({ openedAt: hoursAgo(50) }));
      expect(report.state).toBe('breached');
      expect(report.hoursOpen).toBe(50);
    });

    it('treats a rounded-up hoursOpen as having crossed the threshold', () => {
      // 23.96h rounds to 24.0 -> breached
      expect(computeSlaStatus(pr({ openedAt: hoursAgo(23.96) })).state).toBe('breached');
    });
  });

  describe('custom slaHours', () => {
    it('uses the given SLA for thresholds', () => {
      expect(computeSlaStatus(pr({ openedAt: hoursAgo(5) }), 8).state).toBe('on-track');
      expect(computeSlaStatus(pr({ openedAt: hoursAgo(6) }), 8).state).toBe('at-risk');
      expect(computeSlaStatus(pr({ openedAt: hoursAgo(8) }), 8).state).toBe('breached');
    });

    it('computes dueAt from openedAt plus the SLA', () => {
      const openedAt = '2026-03-10T00:00:00.000Z';
      expect(computeSlaStatus(pr({ openedAt }), 8).dueAt).toBe('2026-03-10T08:00:00.000Z');
    });
  });

  describe('reviewed PRs', () => {
    it('is reviewed regardless of elapsed time, measuring until reviewedAt', () => {
      const report = computeSlaStatus(
        pr({ openedAt: hoursAgo(100), reviewedAt: hoursAgo(70) }),
      );
      expect(report.state).toBe('reviewed');
      expect(report.hoursOpen).toBe(30);
    });

    it('is reviewed when reviewed within the SLA', () => {
      const report = computeSlaStatus(pr({ openedAt: hoursAgo(10), reviewedAt: hoursAgo(7.5) }));
      expect(report.state).toBe('reviewed');
      expect(report.hoursOpen).toBe(2.5);
    });
  });

  describe('report fields', () => {
    it('returns pr number, dueAt and checkedAt from the fixed clock', () => {
      const openedAt = '2026-03-09T12:00:00.000Z';
      const report = computeSlaStatus(pr({ number: 7, openedAt }));
      expect(report.pr).toBe(7);
      expect(report.dueAt).toBe('2026-03-10T12:00:00.000Z');
      expect(report.checkedAt).toBe(NOW.toISOString());
    });

    it('rounds hoursOpen to one decimal place', () => {
      // 1h 20m = 1.333..h -> 1.3
      const openedAt = new Date(NOW.getTime() - 80 * 60 * 1000).toISOString();
      expect(computeSlaStatus(pr({ openedAt })).hoursOpen).toBe(1.3);
    });

    it('generates a unique UUID reportId per call', () => {
      const a = computeSlaStatus(pr());
      const b = computeSlaStatus(pr());
      expect(a.reportId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(a.reportId).not.toBe(b.reportId);
    });
  });

  describe('invalid input', () => {
    it('throws on an unparseable openedAt', () => {
      expect(() => computeSlaStatus(pr({ number: 9, openedAt: 'not-a-date' }))).toThrow(
        'PR #9: invalid openedAt "not-a-date"',
      );
    });

    it('throws on an empty openedAt', () => {
      expect(() => computeSlaStatus(pr({ openedAt: '' }))).toThrow(/invalid openedAt/);
    });
  });
});
