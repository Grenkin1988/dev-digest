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

describe("Multi-Agent Review nav item (SPEC-05)", () => {
  it("is active on the configure and results URLs and links to the repo-scoped page from GLOBAL", () => {
    // Expected: both the Configure run and a results URL highlight the item, not Pull Requests.
    expect(activeKeyFor("/repos/r1/multi-agent")).toBe("multi-agent");
    expect(activeKeyFor("/repos/r1/multi-agent?run=mr1&view=tabs")).toBe("multi-agent");
    // Expected: the item sits in GLOBAL, keyed like activeKeyFor, with a :repoId-templated href.
    const global = NAV.find((g) => g.section === "GLOBAL");
    const item = global?.items.find((i) => i.key === "multi-agent");
    expect(item?.label).toBe("Multi-Agent Review");
    expect(item?.href).toBe("/repos/:repoId/multi-agent");
  });
});

describe("CI Runs nav item (AC-27)", () => {
  it("is active on /ci-runs and is the last item of GLOBAL", () => {
    // Expected: the /ci-runs URL highlights the CI Runs item.
    expect(activeKeyFor("/ci-runs")).toBe("ci-runs");
    // Expected: per the design, CI Runs closes the GLOBAL section and is not in SKILLS LAB.
    const global = NAV.find((g) => g.section === "GLOBAL");
    const last = global?.items[global.items.length - 1];
    expect(last).toMatchObject({ key: "ci-runs", href: "/ci-runs" });
    const lab = NAV.find((g) => g.section === "SKILLS LAB");
    expect(lab?.items.some((i) => i.key === "ci-runs")).toBe(false);
  });
});
