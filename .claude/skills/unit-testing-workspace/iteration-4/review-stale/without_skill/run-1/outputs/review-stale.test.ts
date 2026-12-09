import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isReviewStale, STALE_AFTER_DAYS, type Review } from "./review-stale.js";

const NOW = new Date("2025-01-15T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function makeReview(overrides: Partial<Review> = {}): Review {
  return { id: "r1", createdAt: new Date(NOW.getTime()), status: "open", ...overrides };
}

function daysAgo(days: number, extraMs = 0): Date {
  return new Date(NOW.getTime() - days * DAY_MS - extraMs);
}

describe("isReviewStale", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exposes a 7-day threshold", () => {
    // Expected: the documented threshold is 7 days.
    expect(STALE_AFTER_DAYS).toBe(7);
  });

  it("returns false for a freshly created open review", () => {
    // Expected: age 0 is not stale.
    expect(isReviewStale(makeReview())).toBe(false);
  });

  it("returns false for an open review just under 7 days old", () => {
    // Expected: 1 ms short of the threshold is not stale.
    expect(isReviewStale(makeReview({ createdAt: daysAgo(7, -1) }))).toBe(false);
  });

  it("returns true for an open review exactly 7 days old", () => {
    // Expected: the boundary is inclusive (>=).
    expect(isReviewStale(makeReview({ createdAt: daysAgo(7) }))).toBe(true);
  });

  it("returns true for an open review just over 7 days old", () => {
    // Expected: 1 ms past the threshold is stale.
    expect(isReviewStale(makeReview({ createdAt: daysAgo(7, 1) }))).toBe(true);
  });

  it("returns true for a very old open review", () => {
    // Expected: long-outstanding open reviews are stale.
    expect(isReviewStale(makeReview({ createdAt: daysAgo(365) }))).toBe(true);
  });

  it.each(["merged", "dismissed"] as const)("returns false for an old %s review", (status) => {
    // Expected: non-open reviews are never stale, whatever their age.
    expect(isReviewStale(makeReview({ status, createdAt: daysAgo(30) }))).toBe(false);
  });

  it("returns false for an open review created in the future", () => {
    // Expected: negative age is not stale.
    expect(isReviewStale(makeReview({ createdAt: daysAgo(-1) }))).toBe(false);
  });

  it("does not mutate the review", () => {
    // Expected: the input object is unchanged after the call.
    const review = makeReview({ createdAt: daysAgo(10) });
    const copy = { ...review, createdAt: new Date(review.createdAt) };
    isReviewStale(review);
    expect(review).toEqual(copy);
  });
});
