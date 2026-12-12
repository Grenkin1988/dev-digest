import { describe, it, expect } from "vitest";
import { NAV } from "@devdigest/ui";
import { activeKeyFor } from "./helpers";

describe("activeKeyFor (AC-40)", () => {
  it("highlights Project Context on /repos/:repoId/context and keeps the neighbours distinct", () => {
    expect(activeKeyFor("/repos/r1/context")).toBe("context");
    expect(activeKeyFor("/repos/r1/pulls")).toBe("pulls");
    expect(activeKeyFor("/repos/r1/pulls/482")).toBe("pulls");
    expect(activeKeyFor("/repos/r1/conventions")).toBe("conventions");
    expect(activeKeyFor("/agents/a1")).toBe("agents");
    expect(activeKeyFor("/skills")).toBe("skills");
    expect(activeKeyFor("/")).toBe("");
  });
});

describe("Eval Dashboard nav item (AC-42)", () => {
  it("is active on /eval and every /eval/* route and sits in SKILLS LAB", () => {
    expect(activeKeyFor("/eval")).toBe("eval");
    expect(activeKeyFor("/eval/a1")).toBe("eval");
    const lab = NAV.find((g) => g.section === "SKILLS LAB");
    expect(lab?.items.some((i) => i.href === "/eval" && i.key === "eval")).toBe(true);
  });
});
