import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeSlaStatus, type OpenPr } from './review-sla.js';

const NOW = new Date('2026-01-10T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

/** ISO timestamp `hours` before the frozen NOW. */
const hoursAgo = (hours: number): string => new Date(NOW.getTime() - hours * HOUR_MS).toISOString();

const openPr = (overrides: Partial<OpenPr> = {}): OpenPr => ({
  number: 42,
  openedAt: hoursAgo(1),
  reviewedAt: null,
  ...overrides,
});

describe('computeSlaStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('unreviewed PR state (default 24h SLA)', () => {
    it.each([
      { hours: 0, state: 'on-track' },
      { hours: 17.9, state: 'on-track' },
      { hours: 18, state: 'at-risk' }, // exactly 75% of SLA
      { hours: 23.9, state: 'at-risk' },
      { hours: 24, state: 'breached' }, // exactly at SLA
      { hours: 100, state: 'breached' },
    ])('is $state after $hours hours open', ({ hours, state }) => {
      const report = computeSlaStatus(openPr({ openedAt: hoursAgo(hours) }));
      expect(report.state).toBe(state);
      expect(report.hoursOpen).toBe(hours);
    });
  });

  describe('custom SLA', () => {
    it('applies thresholds relative to slaHours', () => {
      expect(computeSlaStatus(openPr({ openedAt: hoursAgo(2.9) }), 4).state).toBe('on-track');
      expect(computeSlaStatus(openPr({ openedAt: hoursAgo(3) }), 4).state).toBe('at-risk');
      expect(computeSlaStatus(openPr({ openedAt: hoursAgo(4) }), 4).state).toBe('breached');
    });

    it('computes dueAt from openedAt + slaHours', () => {
      const openedAt = '2026-01-10T00:00:00.000Z';
      expect(computeSlaStatus(openPr({ openedAt }), 4).dueAt).toBe('2026-01-10T04:00:00.000Z');
      expect(computeSlaStatus(openPr({ openedAt })).dueAt).toBe('2026-01-11T00:00:00.000Z');
    });
  });

  describe('reviewed PR', () => {
    it('is reviewed even when the review landed after the SLA', () => {
      const report = computeSlaStatus(
        openPr({ openedAt: hoursAgo(50), reviewedAt: hoursAgo(10) }),
      );
      expect(report.state).toBe('reviewed');
      // hoursOpen measures openedAt -> reviewedAt, not -> now
      expect(report.hoursOpen).toBe(40);
    });

    it('is reviewed when reviewed inside the SLA', () => {
      const report = computeSlaStatus(openPr({ openedAt: hoursAgo(5), reviewedAt: hoursAgo(3) }));
      expect(report.state).toBe('reviewed');
      expect(report.hoursOpen).toBe(2);
    });
  });

  describe('hoursOpen rounding', () => {
    it('rounds to one decimal place', () => {
      // 1h 20m = 1.333h -> 1.3
      const openedAt = new Date(NOW.getTime() - 80 * 60 * 1000).toISOString();
      expect(computeSlaStatus(openPr({ openedAt })).hoursOpen).toBe(1.3);
    });

    it('rounding can push a PR across a threshold', () => {
      // 17h 57m = 17.95h -> rounds to 18.0, which is at-risk
      const openedAt = new Date(NOW.getTime() - (17 * 60 + 57) * 60 * 1000).toISOString();
      const report = computeSlaStatus(openPr({ openedAt }));
      expect(report.hoursOpen).toBe(18);
      expect(report.state).toBe('at-risk');
    });
  });

  describe('report metadata', () => {
    it('echoes the PR number and stamps checkedAt with the current time', () => {
      const report = computeSlaStatus(openPr({ number: 7 }));
      expect(report.pr).toBe(7);
      expect(report.checkedAt).toBe(NOW.toISOString());
    });

    it('generates a unique UUID reportId per call', () => {
      const a = computeSlaStatus(openPr());
      const b = computeSlaStatus(openPr());
      expect(a.reportId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(a.reportId).not.toBe(b.reportId);
    });
  });

  describe('invalid input', () => {
    it.each(['not-a-date', ''])('throws for openedAt %j', (openedAt) => {
      expect(() => computeSlaStatus(openPr({ number: 9, openedAt }))).toThrow(
        `PR #9: invalid openedAt "${openedAt}"`,
      );
    });
  });
});
