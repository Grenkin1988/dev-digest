import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { parseDiffTarget, withParam, withParams } from "./helpers";

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

import { usePrDetailParams } from "./usePrDetailParams";

describe("withParam", () => {
  it("sets, replaces and removes a query param, keeping the others", () => {
    expect(withParam("/p", "", "tab", "diff")).toBe("/p?tab=diff");
    expect(withParam("/p", "tab=overview&trace=r1", "tab", "diff")).toBe("/p?tab=diff&trace=r1");
    expect(withParam("/p", "trace=r1", "trace", null)).toBe("/p");
  });
});

describe("withParams (AC-48, Q8)", () => {
  it("applies several updates at once and removes nulls, keeping the order of the other params", () => {
    expect(withParams("/p", "tab=diff&file=a.ts&line=3&trace=r1", { tab: "overview", file: null, line: null })).toBe(
      "/p?tab=overview&trace=r1",
    );
    expect(withParams("/p", "file=a.ts", { file: null })).toBe("/p");
  });
});

describe("parseDiffTarget (AC-44, AC-47)", () => {
  it("reads file and a positive integer line", () => {
    expect(parseDiffTarget("tab=diff&file=src%2Fa.ts&line=12")).toEqual({ file: "src/a.ts", line: 12 });
    expect(parseDiffTarget("?file=src%2Fmy%20file%231.ts")).toEqual({ file: "src/my file#1.ts", line: null });
  });

  it("is null without a non-empty file", () => {
    expect(parseDiffTarget("")).toBeNull();
    expect(parseDiffTarget("tab=diff&line=3")).toBeNull();
    expect(parseDiffTarget("file=")).toBeNull();
  });

  it("drops a malformed line instead of failing", () => {
    for (const line of ["0", "-3", "1.5", "abc", "", "12abc", "99999999999999999999"]) {
      expect(parseDiffTarget(`file=a.ts&line=${line}`)).toEqual({ file: "a.ts", line: null });
    }
  });
});

describe("usePrDetailParams (AC-48)", () => {
  beforeEach(() => {
    nav.replace.mockReset();
  });

  it("exposes the target and setTab clears file and line while keeping the other params", () => {
    nav.search = "tab=diff&file=src%2Fa.ts&line=4&trace=r1";
    const { result } = renderHook(() => usePrDetailParams("repo-1", "482"));
    expect(result.current.tab).toBe("diff");
    expect(result.current.diffTarget).toEqual({ file: "src/a.ts", line: 4 });

    result.current.setTab("overview");
    expect(nav.replace).toHaveBeenCalledWith("/repos/repo-1/pulls/482?tab=overview&trace=r1");
  });

  it("defaults to the overview tab with no target", () => {
    nav.search = "";
    const { result } = renderHook(() => usePrDetailParams("repo-1", "482"));
    expect(result.current.tab).toBe("overview");
    expect(result.current.diffTarget).toBeNull();
  });
});
