import { describe, it, expect } from "vitest";
import type { ProjectDoc } from "@devdigest/shared";
import { agoOf, groupByFolder, indexView, type TreeNode } from "./helpers";

const doc = (path: string): ProjectDoc => ({
  path,
  type: path.startsWith("specs/") ? "specs" : "docs",
  tokens: 1,
  too_large: false,
  used_by: { agents: 0, skills: 0 },
});

const shape = (nodes: TreeNode[]): unknown[] =>
  nodes.map((n) => (n.kind === "doc" ? n.name : { [n.name]: shape(n.children) }));

describe("groupByFolder", () => {
  it("nests by folder, files before sub-folders, each sorted by name", () => {
    const tree = groupByFolder([
      doc("docs/setup.md"),
      doc("docs/arch/layering.md"),
      doc("specs/public-api.md"),
      doc("docs/arch/adr/0001.md"),
      doc("docs/a.md"),
    ]);
    expect(shape(tree)).toEqual([
      { docs: ["a.md", "setup.md", { arch: ["layering.md", { adr: ["0001.md"] }] }] },
      { specs: ["public-api.md"] },
    ]);
    const docs = tree[0] as Extract<TreeNode, { kind: "folder" }>;
    expect(docs.path).toBe("docs");
  });

  it("is empty for no docs and keeps a root-level doc at the top", () => {
    expect(groupByFolder([])).toEqual([]);
    expect(shape(groupByFolder([doc("x.md")]))).toEqual(["x.md"]);
  });
});

describe("indexView", () => {
  it("collapses the contract enum to what the bar shows", () => {
    expect(indexView(undefined)).toBe("never");
    expect(indexView("never")).toBe("never");
    for (const s of ["running", "cloning", "parsing", "embedding"] as const) expect(indexView(s)).toBe("running");
    expect(indexView("done")).toBe("done");
    expect(indexView("error")).toBe("error");
  });
});

describe("agoOf", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const at = (msBefore: number) => new Date(now - msBefore).toISOString();
  it("buckets into now / minutes / hours / days", () => {
    expect(agoOf(at(10_000), now)).toEqual({ key: "now" });
    expect(agoOf(at(3 * 60_000), now)).toEqual({ key: "minutes", count: 3 });
    expect(agoOf(at(59 * 60_000), now)).toEqual({ key: "minutes", count: 59 });
    expect(agoOf(at(60 * 60_000), now)).toEqual({ key: "hours", count: 1 });
    expect(agoOf(at(25 * 3_600_000), now)).toEqual({ key: "days", count: 1 });
  });
  it("a timestamp in the future counts as now", () => {
    expect(agoOf(at(-5 * 60_000), now)).toEqual({ key: "now" });
  });
});
