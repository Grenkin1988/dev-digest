import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isReviewStale, STALE_AFTER_DAYS, type Review } from "./review-stale.js";

const NOW = new Date("2026-01-15T10:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function makeReview(overrides: Partial<Review> = {}): Review {
  return { id: "r1", createdAt: new Date(NOW.getTime()), status: "open", ...overrides };
}

function daysAgo(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

describe("isReviewStale", () => {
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

  it("open review older than the threshold", () => {
    // An open review created 10 days ago is stale.
    expect(isReviewStale(makeReview({ createdAt: daysAgo(10 * DAY_MS) }))).toBe(true);
  });

  it("freshly created open review", () => {
    // A review created just now is not stale.
    expect(isReviewStale(makeReview())).toBe(false);
  });

  it("open review exactly at the boundary", () => {
    // Exactly 7 days old counts as stale because the comparison is inclusive.
    expect(STALE_AFTER_DAYS).toBe(7);
    expect(isReviewStale(makeReview({ createdAt: daysAgo(7 * DAY_MS) }))).toBe(true);
  });

  it("open review one millisecond under the boundary", () => {
    // Just under 7 days old is not yet stale.
    expect(isReviewStale(makeReview({ createdAt: daysAgo(7 * DAY_MS - 1) }))).toBe(false);
  });

  it.each(["merged", "dismissed"] as const)("old %s review", (status) => {
    // A non-open review is never stale, however old it is.
    expect(isReviewStale(makeReview({ status, createdAt: daysAgo(30 * DAY_MS) }))).toBe(false);
  });
});
