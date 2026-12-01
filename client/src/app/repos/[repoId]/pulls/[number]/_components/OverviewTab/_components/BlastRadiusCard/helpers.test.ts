import { describe, it, expect } from "vitest";
import { canResync, initialOpen, linkSha, reasonKey } from "./helpers";

describe("linkSha", () => {
  it("prefers the indexed SHA", () => {
    expect(linkSha({ indexed_sha: "idx123" }, "head456")).toBe("idx123");
  });
  it("falls back to the PR head when the index has no SHA (null or empty)", () => {
    expect(linkSha({ indexed_sha: null }, "head456")).toBe("head456");
    expect(linkSha({ indexed_sha: "" }, "head456")).toBe("head456");
  });
});

describe("reasonKey", () => {
  it("maps a reason to its message key", () => {
    expect(reasonKey("index_partial")).toBe("degraded.reason.index_partial");
    expect(reasonKey("flag_off")).toBe("degraded.reason.flag_off");
  });
});

describe("canResync", () => {
  it("is false for flag_off and for no reason", () => {
    expect(canResync("flag_off")).toBe(false);
    expect(canResync(null)).toBe(false);
  });
  it("is true for the other reasons", () => {
    for (const r of ["index_failed", "index_partial", "repo_too_large", "no_data"] as const) {
      expect(canResync(r)).toBe(true);
    }
  });
});

describe("initialOpen", () => {
  it("opens the first group only", () => {
    expect(initialOpen([{ symbol: "a" }, { symbol: "b" }])).toBe("a");
    expect(initialOpen([])).toBeNull();
  });
});
