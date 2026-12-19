import { describe, it, expect } from "vitest";
import { formatDurationMs } from "./format-duration";

describe("formatDurationMs", () => {
  it("renders null and non-finite as an em dash, never 0s", () => {
    // Expected: "no data" is "—".
    expect(formatDurationMs(null)).toBe("—");
    expect(formatDurationMs(undefined)).toBe("—");
    expect(formatDurationMs(Number.NaN)).toBe("—");
  });

  it("renders seconds with one decimal and minutes above a minute", () => {
    // Expected: 6200 ms is 6.2 s.
    expect(formatDurationMs(6200)).toBe("6.2s");
    // Expected: a real zero stays "0.0s" (distinct from "no data").
    expect(formatDurationMs(0)).toBe("0.0s");
    // Expected: 65 s becomes minutes + seconds.
    expect(formatDurationMs(65_000)).toBe("1m 5s");
  });
});
