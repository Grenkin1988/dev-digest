import { describe, it, expect } from "vitest";
import type { BriefRisk, PrBriefRecord } from "@devdigest/shared";
import { diffHref, formatRef, missingItems, shortSha, sortRisks } from "./helpers";

const risk = (title: string, severity: BriefRisk["severity"]): BriefRisk => ({
  kind: "k",
  title,
  explanation: "e",
  severity,
  refs: [{ file: "a.ts" }],
});

describe("sortRisks (AC-31)", () => {
  it("orders high, medium, low and keeps the model's order within a severity", () => {
    const sorted = sortRisks([
      risk("low-1", "low"),
      risk("med-1", "medium"),
      risk("high-1", "high"),
      risk("med-2", "medium"),
      risk("high-2", "high"),
    ]);
    expect(sorted.map((r) => r.title)).toEqual(["high-1", "high-2", "med-1", "med-2", "low-1"]);
  });

  it("does not mutate its input", () => {
    const input = [risk("l", "low"), risk("h", "high")];
    sortRisks(input);
    expect(input.map((r) => r.title)).toEqual(["l", "h"]);
  });
});

describe("formatRef (AC-31)", () => {
  it("renders path, path:a and path:a-b", () => {
    expect(formatRef({ file: "src/a.ts" })).toBe("src/a.ts");
    expect(formatRef({ file: "src/a.ts", line_start: 12 })).toBe("src/a.ts:12");
    expect(formatRef({ file: "src/a.ts", line_start: 12, line_end: 12 })).toBe("src/a.ts:12");
    expect(formatRef({ file: "src/a.ts", line_start: 12, line_end: 20 })).toBe("src/a.ts:12-20");
  });
});

describe("diffHref (AC-34, AC-35)", () => {
  const base = "/repos/r1/pulls/482";

  it("encodes spaces, unicode, # and ? in the path", () => {
    expect(diffHref(base, "src/my file.ts")).toBe(`${base}?tab=diff&file=src%2Fmy%20file.ts`);
    expect(diffHref(base, "src/ünï.ts")).toBe(`${base}?tab=diff&file=src%2F%C3%BCn%C3%AF.ts`);
    expect(diffHref(base, "a#b?c&d.ts")).toBe(`${base}?tab=diff&file=a%23b%3Fc%26d.ts`);
  });

  it("round-trips through URLSearchParams", () => {
    const file = "dir/a b#c?d&e=f ü.ts";
    const params = new URL(`http://x${diffHref(base, file, 7)}`).searchParams;
    expect(params.get("file")).toBe(file);
    expect(params.get("line")).toBe("7");
    expect(params.get("tab")).toBe("diff");
  });

  it("adds line only for a positive integer", () => {
    expect(diffHref(base, "a.ts", 5)).toBe(`${base}?tab=diff&file=a.ts&line=5`);
    for (const bad of [undefined, null, 0, -3, 1.5, Number.NaN]) {
      expect(diffHref(base, "a.ts", bad)).toBe(`${base}?tab=diff&file=a.ts`);
    }
  });
});

describe("shortSha", () => {
  it("keeps the first 7 characters", () => {
    expect(shortSha("0123456789abcdef")).toBe("0123456");
    expect(shortSha("abc")).toBe("abc");
  });
});

describe("missingItems (AC-36, AC-37)", () => {
  const brief = (over: Partial<PrBriefRecord> = {}): PrBriefRecord => ({
    summary: "s",
    risks: [],
    review_focus: [],
    head_sha: "abc",
    generated_at: "2026-12-05T00:00:00.000Z",
    provider: "p",
    model: "m",
    tokens_in: null,
    tokens_out: null,
    cost_usd: null,
    inputs: [],
    missing: [],
    dropped: { risks: 0, review_focus: 0 },
    ...over,
  });

  it("is empty when nothing is missing", () => {
    expect(missingItems(brief())).toEqual([]);
  });

  it("lists missing inputs with their ref (empty when none), then a truncated body, then dropped docs", () => {
    const items = missingItems(
      brief({
        missing: [
          { input: "intent", reason: "not_derived" },
          { input: "issue", ref: "#12", reason: "no_token" },
        ],
        inputs: [
          { kind: "body", ref: "pr-description", tokens: 10, truncated: true, dropped: false },
          { kind: "doc", ref: "docs/a.md", tokens: 5, truncated: true, dropped: true },
          { kind: "doc", ref: "docs/b.md", tokens: 5, truncated: true, dropped: true },
          { kind: "doc", ref: "docs/c.md", tokens: 5, truncated: false, dropped: false },
        ],
      }),
    );
    expect(items).toEqual([
      { kind: "missing", input: "intent", ref: "", reason: "not_derived" },
      { kind: "missing", input: "issue", ref: "#12", reason: "no_token" },
      { kind: "truncated" },
      { kind: "dropped", count: 2 },
    ]);
  });

  it("a body that was not truncated adds no note", () => {
    const items = missingItems(
      brief({ inputs: [{ kind: "body", ref: "pr-description", tokens: 10, truncated: false, dropped: false }] }),
    );
    expect(items).toEqual([]);
  });
});
