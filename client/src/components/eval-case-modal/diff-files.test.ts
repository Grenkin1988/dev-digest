import { describe, it, expect } from "vitest";
import { parseDiffFiles, uncitableItems } from "./diff-files";

const DIFF = [
  "diff --git a/src/auth.ts b/src/auth.ts",
  "--- a/src/auth.ts",
  "+++ b/src/auth.ts",
  "@@ -10,3 +10,5 @@",
  " keep",
  "+added one",
  "+added two",
  "-removed",
  " tail",
  "diff --git a/src/db.ts b/src/db.ts",
  "--- a/src/db.ts",
  "+++ b/src/db.ts",
  "@@ -1,1 +1,2 @@",
  " a",
  "+b",
  "",
].join("\n");

describe("parseDiffFiles (AC-51)", () => {
  it("lists every file of the diff with its additions and deletions", () => {
    // Expected: auth.ts has 2 added lines and 1 removed line; db.ts has 1 added line.
    const files = parseDiffFiles(DIFF);
    expect(files.map((f) => ({ path: f.path, additions: f.additions, deletions: f.deletions }))).toEqual([
      { path: "src/auth.ts", additions: 2, deletions: 1 },
      { path: "src/db.ts", additions: 1, deletions: 0 },
    ]);
  });

  it("returns no files for text that is not a unified diff, and never throws", () => {
    expect(parseDiffFiles("")).toEqual([]);
    expect(parseDiffFiles("just some pasted text")).toEqual([]);
  });

  it("keeps untrusted path text as a plain string", () => {
    const files = parseDiffFiles("diff --git a/x b/x\n--- a/x\n+++ b/<img src=x onerror=alert(1)>\n@@ -1,1 +1,1 @@\n+a\n");
    expect(files[0]?.path).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("uncitableItems (AC-52, mirrors SPEC-03 AC-7)", () => {
  const files = parseDiffFiles(DIFF);

  it("accepts an item whose range intersects the new-side lines of its file", () => {
    // Expected: lines 11-12 of auth.ts are the two added lines.
    expect(uncitableItems([{ kind: "must_find", file: "src/auth.ts", start_line: 11, end_line: 12 }], files)).toEqual([]);
    // Expected: a single line is enough, and a missing end_line means the start line.
    expect(uncitableItems([{ kind: "must_find", file: "src/db.ts", start_line: 2 }], files)).toEqual([]);
  });

  it("flags an item whose file is not in the diff", () => {
    expect(uncitableItems([{ kind: "must_find", file: "src/other.ts", start_line: 1 }], files)).toEqual([
      { index: 0, kind: "file", file: "src/other.ts", start: 1, end: 1 },
    ]);
  });

  it("flags an item whose range is outside every hunk of its file", () => {
    const out = uncitableItems(
      [
        { kind: "must_find", file: "src/db.ts", start_line: 2 },
        { kind: "must_not_flag", file: "src/db.ts", start_line: 40, end_line: 44 },
      ],
      files,
    );
    expect(out).toEqual([{ index: 1, kind: "range", file: "src/db.ts", start: 40, end: 44 }]);
  });

  it("swaps a reversed range before checking it", () => {
    // Expected: 12-11 is the same range as 11-12, which is covered.
    expect(uncitableItems([{ kind: "must_find", file: "src/auth.ts", start_line: 12, end_line: 11 }], files)).toEqual([]);
  });

  it("does not count the deleted line as a new-side line", () => {
    // Expected: auth.ts new side is 10..13 (keep, two added, tail); line 14 is outside.
    expect(uncitableItems([{ kind: "must_find", file: "src/auth.ts", start_line: 14 }], files)).toHaveLength(1);
    expect(uncitableItems([{ kind: "must_find", file: "src/auth.ts", start_line: 13 }], files)).toEqual([]);
  });
});
