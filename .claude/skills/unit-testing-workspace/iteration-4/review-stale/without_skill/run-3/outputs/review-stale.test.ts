import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isReviewStale, STALE_AFTER_DAYS, type Review } from "./review-stale.js";

const NOW = new Date("2026-01-15T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function makeReview(overrides: Partial<Review> = {}): Review {
  return { id: "r1", createdAt: new Date(NOW.getTime() - 10 * DAY_MS), status: "open", ...overrides };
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

  it("is stale when open and older than 7 days", () => {
    expect(isReviewStale(makeReview({ createdAt: new Date(NOW.getTime() - 8 * DAY_MS) }))).toBe(true);
  });

  it("is stale at exactly 7 days (inclusive boundary)", () => {
    expect(isReviewStale(makeReview({ createdAt: new Date(NOW.getTime() - 7 * DAY_MS) }))).toBe(true);
  });

  it("is not stale 1 ms before the 7 day boundary", () => {
    expect(isReviewStale(makeReview({ createdAt: new Date(NOW.getTime() - 7 * DAY_MS + 1) }))).toBe(false);
  });

  it("is not stale when freshly created", () => {
    expect(isReviewStale(makeReview({ createdAt: new Date(NOW) }))).toBe(false);
  });

  it("is not stale when created in the future", () => {
    expect(isReviewStale(makeReview({ createdAt: new Date(NOW.getTime() + DAY_MS) }))).toBe(false);
  });

  it.each(["merged", "dismissed"] as const)("is never stale when status is %s", (status) => {
    expect(isReviewStale(makeReview({ status, createdAt: new Date(NOW.getTime() - 30 * DAY_MS) }))).toBe(false);
  });

  it("becomes stale as the clock advances", () => {
    const review = makeReview({ createdAt: new Date(NOW) });
    expect(isReviewStale(review)).toBe(false);
    vi.setSystemTime(new Date(NOW.getTime() + 7 * DAY_MS));
    expect(isReviewStale(review)).toBe(true);
  });
});
