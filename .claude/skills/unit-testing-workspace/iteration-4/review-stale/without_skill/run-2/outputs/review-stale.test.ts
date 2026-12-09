import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isReviewStale, STALE_AFTER_DAYS, type Review } from "./review-stale.js";

const NOW = new Date("2026-01-15T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function makeReview(overrides: Partial<Review> = {}): Review {
  return { id: "r1", createdAt: new Date(NOW.getTime()), status: "open", ...overrides };
}

describe("isReviewStale", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("exposes a 7 day threshold", () => {
    expect(STALE_AFTER_DAYS).toBe(7);
  });

  it("is not stale when open and created just now", () => {
    expect(isReviewStale(makeReview())).toBe(false);
  });

  it("is not stale when open and 6 days old", () => {
    const review = makeReview({ createdAt: new Date(NOW.getTime() - 6 * DAY_MS) });
    expect(isReviewStale(review)).toBe(false);
  });

  it("is not stale 1 ms before the 7 day boundary", () => {
    const review = makeReview({ createdAt: new Date(NOW.getTime() - 7 * DAY_MS + 1) });
    expect(isReviewStale(review)).toBe(false);
  });

  it("is stale exactly at the 7 day boundary", () => {
    const review = makeReview({ createdAt: new Date(NOW.getTime() - 7 * DAY_MS) });
    expect(isReviewStale(review)).toBe(true);
  });

  it("is stale when open and older than 7 days", () => {
    const review = makeReview({ createdAt: new Date(NOW.getTime() - 30 * DAY_MS) });
    expect(isReviewStale(review)).toBe(true);
  });

  it.each(["merged", "dismissed"] as const)("is never stale when status is %s", (status) => {
    const review = makeReview({ status, createdAt: new Date(NOW.getTime() - 30 * DAY_MS) });
    expect(isReviewStale(review)).toBe(false);
  });

  it("is not stale when createdAt is in the future", () => {
    const review = makeReview({ createdAt: new Date(NOW.getTime() + DAY_MS) });
    expect(isReviewStale(review)).toBe(false);
  });

  it("becomes stale as the clock advances", () => {
    const review = makeReview();
    expect(isReviewStale(review)).toBe(false);
    vi.advanceTimersByTime(7 * DAY_MS);
    expect(isReviewStale(review)).toBe(true);
  });
});
