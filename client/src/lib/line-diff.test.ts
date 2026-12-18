import { describe, it, expect } from "vitest";
import { isSameText, lineDiff } from "./line-diff";

describe("lineDiff", () => {
  it("marks removed and added lines and keeps shared ones", () => {
    const d = lineDiff("a\nb\nc", "a\nB\nc\nd");
    expect(d).toEqual([
      { kind: "same", text: "a" },
      { kind: "del", text: "b" },
      { kind: "add", text: "B" },
      { kind: "same", text: "c" },
      { kind: "add", text: "d" },
    ]);
  });
  it("reports identical text, ignoring CRLF", () => {
    expect(isSameText(lineDiff("x\r\ny", "x\ny"))).toBe(true);
    expect(isSameText(lineDiff("x", "y"))).toBe(false);
  });
});
