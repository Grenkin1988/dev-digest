import { describe, it, expect } from "vitest";
import { isOutdated } from "./helpers";

describe("isOutdated (AC-3)", () => {
  it("is true when the agent moved past the exported version", () => {
    expect(isOutdated(3, 4)).toBe(true);
  });
  it("is false when the exported version equals the agent version", () => {
    expect(isOutdated(4, 4)).toBe(false);
  });
  it("is false when the exported version is ahead (never flags a newer export)", () => {
    expect(isOutdated(5, 4)).toBe(false);
  });
});
