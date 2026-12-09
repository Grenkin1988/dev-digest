import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isReviewStale, STALE_AFTER_DAYS, type Review } from './review-stale.js';

const NOW = new Date('2026-01-15T10:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function makeReview(overrides: Partial<Review> = {}): Review {
  return { id: 'r1', createdAt: new Date(NOW.getTime()), status: 'open', ...overrides };
}

function daysAgo(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

describe('isReviewStale', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('open review older than the threshold', () => {
    const review = makeReview({ createdAt: daysAgo(STALE_AFTER_DAYS * DAY_MS + 3 * DAY_MS) });
    // An open review well past 7 days is stale.
    expect(isReviewStale(review)).toBe(true);
  });

  it('freshly created open review', () => {
    // A review created just now is not stale.
    expect(isReviewStale(makeReview())).toBe(false);
  });

  it('open review exactly at the 7-day boundary', () => {
    const review = makeReview({ createdAt: daysAgo(STALE_AFTER_DAYS * DAY_MS) });
    // The threshold is inclusive (>=), so exactly 7 days old is stale.
    expect(isReviewStale(review)).toBe(true);
  });

  it('open review one millisecond short of the boundary', () => {
    const review = makeReview({ createdAt: daysAgo(STALE_AFTER_DAYS * DAY_MS - 1) });
    // Just under 7 days is still fresh.
    expect(isReviewStale(review)).toBe(false);
  });

  it.each(['merged', 'dismissed'] as const)('old %s review', (status) => {
    const review = makeReview({ status, createdAt: daysAgo(30 * DAY_MS) });
    // Only open reviews can be stale; closed ones never are, however old.
    expect(isReviewStale(review)).toBe(false);
  });
});
