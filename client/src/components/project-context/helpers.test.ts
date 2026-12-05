import { describe, it, expect } from "vitest";
import type { AttachedDoc, ProjectDoc, ProjectDocList } from "@devdigest/shared";
import {
  effectiveTokens,
  filterRows,
  mergeAttached,
  offendingPaths,
  splitPath,
  toggleAttached,
  visibleRows,
} from "./helpers";
import { moveItem } from "@/lib/reorder";
import { shouldFilterOnServer } from "@/lib/hooks/project-context";

const doc = (path: string, over: Partial<ProjectDoc> = {}): ProjectDoc => ({
  path,
  type: path.startsWith("specs/") ? "specs" : "docs",
  tokens: 10,
  too_large: false,
  used_by: { agents: 0, skills: 0 },
  ...over,
});
const att = (path: string, over: Partial<AttachedDoc> = {}): AttachedDoc => ({
  path,
  missing: false,
  type: "docs",
  tokens: 10,
  too_large: false,
  ...over,
});

describe("mergeAttached (AC-17, AC-22, AC-24)", () => {
  it("puts missing first, then attached in stored order, then the rest by path", () => {
    const rows = mergeAttached(
      [doc("docs/b.md"), doc("docs/a.md"), doc("specs/c.md"), doc("docs/d.md")],
      [att("specs/c.md"), att("docs/old.md", { missing: true, tokens: undefined }), att("docs/b.md")],
    );
    expect(rows.map((r) => [r.path, r.attached, r.missing])).toEqual([
      ["docs/old.md", true, true],
      ["specs/c.md", true, false],
      ["docs/b.md", true, false],
      ["docs/a.md", false, false],
      ["docs/d.md", false, false],
    ]);
  });

  it("keeps an attached doc the list does not contain, using its own metadata (past the cap)", () => {
    const rows = mergeAttached([doc("docs/a.md")], [att("docs/zzz.md", { tokens: 77 })]);
    expect(rows[0]).toMatchObject({ path: "docs/zzz.md", tokens: 77, attached: true, name: "zzz.md", folder: "docs/" });
  });

  it("splits a path into name and folder", () => {
    expect(splitPath("docs/arch/layering.md")).toEqual({ name: "layering.md", folder: "docs/arch/" });
    expect(splitPath("a.md")).toEqual({ name: "a.md", folder: "" });
  });
});

describe("effectiveTokens (AC-22)", () => {
  it("counts each path once, agent first, ignoring missing and too-large docs", () => {
    const total = effectiveTokens(
      [att("docs/a.md", { tokens: 100 }), att("docs/gone.md", { missing: true, tokens: 50 }), att("docs/big.md", { too_large: true, tokens: 900 })],
      [{ docs: [att("docs/a.md", { tokens: 100 }), att("docs/s.md", { tokens: 30 })] }, { docs: [att("docs/s.md", { tokens: 30 })] }],
    );
    expect(total).toBe(130);
    expect(effectiveTokens([])).toBe(0);
  });
});

describe("filtering (AC-62)", () => {
  const docs = [doc("docs/a.md"), doc("specs/api.md")];

  it("filters locally by case-insensitive path substring, empty query keeps all", () => {
    const rows = mergeAttached(docs, []);
    expect(filterRows(rows, " API ").map((r) => r.path)).toEqual(["specs/api.md"]);
    expect(filterRows(rows, "")).toHaveLength(2);
  });

  it("switches to the server only when the unfiltered list was truncated", () => {
    const list = (truncated: boolean): ProjectDocList => ({
      state: "available",
      docs,
      truncated,
      total: 2,
      search_roots: [],
    });
    expect(shouldFilterOnServer(list(true))).toBe(true);
    expect(shouldFilterOnServer(list(false))).toBe(false);
    expect(shouldFilterOnServer({ state: "not_available", reason: "x" })).toBe(false);
    expect(shouldFilterOnServer(undefined)).toBe(false);
  });

  it("with a server-filtered list, only attached rows are matched locally and server docs are not re-filtered", () => {
    const rows = visibleRows([doc("docs/server-hit.md")], [att("docs/mine.md"), att("specs/other.md")], "mine", true);
    expect(rows.map((r) => r.path)).toEqual(["docs/mine.md", "docs/server-hit.md"]);
    // a server doc that is also attached is not duplicated
    const dup = visibleRows([doc("docs/mine.md")], [att("docs/mine.md")], "mine", true);
    expect(dup.map((r) => r.path)).toEqual(["docs/mine.md"]);
    expect(visibleRows(docs, [], "api", false).map((r) => r.path)).toEqual(["specs/api.md"]);
  });
});

describe("moveItem and toggleAttached", () => {
  it("moves without mutating, clamps, and ignores a bad index", () => {
    const a = ["x", "y", "z"];
    expect(moveItem(a, 0, 1)).toEqual(["y", "x", "z"]);
    expect(moveItem(a, 2, 99)).toBe(a);
    expect(moveItem(a, 1, -5)).toEqual(["y", "x", "z"]);
    expect(moveItem(a, 9, 0)).toBe(a);
    expect(a).toEqual(["x", "y", "z"]);
  });

  it("appends a new path at the end and detaches an attached one (AC-18)", () => {
    expect(toggleAttached(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    expect(toggleAttached(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("offendingPaths", () => {
  it("reads details.paths from a 400, and nothing from other errors", () => {
    expect(offendingPaths({ paths: ["a", "b", 3] })).toEqual(["a", "b"]);
    expect(offendingPaths(undefined)).toEqual([]);
    expect(offendingPaths({ paths: "a" })).toEqual([]);
    expect(offendingPaths({})).toEqual([]);
  });
});
