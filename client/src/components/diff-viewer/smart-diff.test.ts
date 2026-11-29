import { describe, it, expect } from "vitest";
import type { FindingRecord, PrFile, SmartDiffGroup } from "@devdigest/shared";
import {
  diffTotals,
  findingsByPath,
  findingsOnLine,
  findingsOutsideFiles,
  groupFilesByRole,
  groupFindingFileCount,
  partitionFindings,
  topSeverity,
} from "./smart-diff";
import { keysForLine } from "./comments";
import { parsePatch } from "./helpers";

const file = (path: string, additions = 1, deletions = 0): PrFile => ({ path, additions, deletions, patch: "" });

function finding(over: Partial<FindingRecord> & Pick<FindingRecord, "id">): FindingRecord {
  return {
    severity: "WARNING",
    category: "bug",
    title: `F ${over.id}`,
    file: "src/a.ts",
    start_line: 1,
    end_line: 1,
    rationale: "",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

describe("groupFilesByRole", () => {
  const groups: SmartDiffGroup[] = [
    { role: "core", files: [{ path: "src/b.ts", additions: 1, deletions: 0, finding_lines: [] }, { path: "src/a.ts", additions: 1, deletions: 0, finding_lines: [] }] },
    { role: "docs", files: [{ path: "README.md", additions: 1, deletions: 0, finding_lines: [] }] },
  ];

  it("follows the server group order, keeps GitHub order inside a group", () => {
    const out = groupFilesByRole([file("README.md"), file("src/a.ts"), file("src/b.ts")], groups);
    expect(out.map((g) => g.role)).toEqual(["core", "docs"]);
    expect(out[0]!.files.map((f) => f.path)).toEqual(["src/a.ts", "src/b.ts"]);
  });

  it("falls back to core for a file the server did not list, and drops empty groups", () => {
    const out = groupFilesByRole([file("src/new.ts")], groups);
    expect(out).toHaveLength(1);
    expect(out[0]!.role).toBe("core");
    expect(out[0]!.files.map((f) => f.path)).toEqual(["src/new.ts"]);
  });
});

describe("findings helpers", () => {
  const a1 = finding({ id: "a1", file: "src/a.ts", start_line: 5 });
  const a2 = finding({ id: "a2", file: "src/a.ts", start_line: 99, severity: "CRITICAL" });
  const b1 = finding({ id: "b1", file: "src/b.ts", start_line: 2, severity: "SUGGESTION" });

  it("partitionFindings splits anchored (RIGHT:start_line) from unanchored", () => {
    const { matched, unanchored } = partitionFindings([a1, a2], new Set(["RIGHT:5", "RIGHT:6"]));
    expect(matched.get("RIGHT:5")).toEqual([a1]);
    expect(unanchored).toEqual([a2]);
  });

  it("topSeverity picks the highest level, null when empty", () => {
    expect(topSeverity([a1, b1])).toBe("WARNING");
    expect(topSeverity([b1, a2, a1])).toBe("CRITICAL");
    expect(topSeverity([])).toBeNull();
  });

  it("groupFindingFileCount counts files, not findings", () => {
    const byPath = findingsByPath([a1, a2, b1]);
    expect(groupFindingFileCount([file("src/a.ts"), file("src/b.ts"), file("src/c.ts")], byPath)).toBe(2);
    expect(groupFindingFileCount([file("src/c.ts")], byPath)).toBe(0);
  });
});

describe("diffTotals", () => {
  it("sums files, additions and deletions", () => {
    expect(diffTotals([file("a", 3, 1), file("b", 4, 2)])).toEqual({ files: 2, additions: 7, deletions: 3 });
    expect(diffTotals([])).toEqual({ files: 0, additions: 0, deletions: 0 });
  });
});

describe("findingsOutsideFiles", () => {
  it("returns only findings whose file is not in the diff", () => {
    const inDiff = finding({ id: "a", file: "src/a.ts" });
    const missing = finding({ id: "b", file: "src/missing.ts" });
    expect(findingsOutsideFiles([inDiff, missing], [file("src/a.ts")])).toEqual([missing]);
    expect(findingsOutsideFiles([inDiff], [])).toEqual([inDiff]);
  });
});

describe("findings next to deleted lines (the FileCard path: parsePatch → keysForLine → partition)", () => {
  // Old lines 11-12 deleted; the new side only has line 10.
  const lines = parsePatch("@@ -10,3 +10,1 @@\n a\n-x\n-y");
  const keys = new Set(lines.flatMap(keysForLine));
  const shownOn = (matched: Map<string, FindingRecord[]>) =>
    lines.flatMap((ln) => findingsOnLine(ln, matched));

  it("a deleted line only yields a LEFT key, so it cannot anchor a (RIGHT-side) finding", () => {
    const del = lines.find((ln) => ln.kind === "del")!;
    expect(keysForLine(del)).toEqual(["LEFT:11"]);
  });

  it("a finding whose line number exists only on the deleted side goes to the unanchored block", () => {
    const f = finding({ id: "gone", start_line: 12 });
    const { matched, unanchored } = partitionFindings([f], keys);
    expect(unanchored).toEqual([f]);
    expect(shownOn(matched)).toEqual([]);
  });

  it("every matched finding is rendered on some line (nothing is silently dropped)", () => {
    const fs = [finding({ id: "ctx", start_line: 10 }), finding({ id: "del", start_line: 11 })];
    const { matched, unanchored } = partitionFindings(fs, keys);
    expect([...shownOn(matched), ...unanchored].map((f) => f.id).sort()).toEqual(["ctx", "del"]);
  });
});
