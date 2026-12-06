import { describe, it, expect } from "vitest";
import { lineInRendered, parsePatch } from "./helpers";

describe("lineInRendered (AC-46)", () => {
  const lines = parsePatch("@@ -10,3 +20,4 @@\n ctx\n-old\n+new1\n+new2\n tail");

  it("is true for added and context new-side line numbers", () => {
    expect(lineInRendered(lines, 20)).toBe(true); // ctx
    expect(lineInRendered(lines, 21)).toBe(true); // add
    expect(lineInRendered(lines, 22)).toBe(true); // add
    expect(lineInRendered(lines, 23)).toBe(true); // ctx
  });

  it("is false for a number outside the hunks, and never matches a deleted line's old number", () => {
    expect(lineInRendered(lines, 19)).toBe(false);
    expect(lineInRendered(lines, 24)).toBe(false);
    expect(lineInRendered(lines, 11)).toBe(false); // old-side number of the deleted line
    expect(lineInRendered(lines, 0)).toBe(false);
  });

  it("is false for an empty patch", () => {
    expect(lineInRendered(parsePatch(null), 1)).toBe(false);
    expect(lineInRendered([], 1)).toBe(false);
  });

  it("covers several hunks and not the gap between them", () => {
    const two = parsePatch("@@ -1,1 +1,2 @@\n a\n+b\n@@ -50,1 +60,2 @@\n x\n+y");
    expect(lineInRendered(two, 2)).toBe(true);
    expect(lineInRendered(two, 61)).toBe(true);
    expect(lineInRendered(two, 30)).toBe(false);
  });
});
