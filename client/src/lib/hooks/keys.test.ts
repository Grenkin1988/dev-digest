/* The key VALUES are a contract between screens (one screen reads a key,
   another invalidates it). Pin them so a refactor cannot silently split a cache. */
import { describe, it, expect } from "vitest";
import { agentKeys, ciKeys, blastKeys, conventionKeys, evalKeys, intentKeys, projectContextKeys, pullKeys, repoKeys, reviewKeys, settingsKeys, skillKeys, smartDiffKeys } from "./keys";

describe("project context keys", () => {
  it("keep the values the picker, tabs and page share", () => {
    expect(projectContextKeys.docsAll).toEqual(["project-docs"]);
    expect(projectContextKeys.docs("r1", "q")).toEqual(["project-docs", "r1", "q"]);
    expect(projectContextKeys.preview("r1", "docs/a.md")).toEqual(["project-doc-preview", "r1", "docs/a.md"]);
    expect(projectContextKeys.index("r1")).toEqual(["doc-index", "r1"]);
    expect(projectContextKeys.agent("a1", "r1")).toEqual(["agent-context", "a1", "r1"]);
    expect(projectContextKeys.skill("s1", "r1")).toEqual(["skill-context", "s1", "r1"]);
  });

  it("the docs prefix reaches every per-repo, per-filter list (so a save refreshes 'used by')", () => {
    expect(projectContextKeys.docs("r1", "x").slice(0, projectContextKeys.docsAll.length)).toEqual([
      ...projectContextKeys.docsAll,
    ]);
  });
});

describe("eval keys", () => {
  const agent = { kind: "agent", id: "a1" } as const;
  const skill = { kind: "skill", id: "s1" } as const;

  it("keep the values the eval screens, the case modal and the delete cleanup share (owner-keyed)", () => {
    expect(evalKeys.all).toEqual(["eval"]);
    expect(evalKeys.cases(agent)).toEqual(["eval", "cases", "agent", "a1"]);
    expect(evalKeys.cases(skill)).toEqual(["eval", "cases", "skill", "s1"]);
    expect(evalKeys.runs(agent)).toEqual(["eval", "runs", "agent", "a1"]);
    expect(evalKeys.runs(skill)).toEqual(["eval", "runs", "skill", "s1"]);
    expect(evalKeys.run("r1")).toEqual(["eval", "run", "r1"]);
    expect(evalKeys.draft("f1")).toEqual(["eval", "draft", "f1"]);
    expect(evalKeys.overview).toEqual(["eval", "overview"]);
    expect(evalKeys.dashboard("a1", 30)).toEqual(["eval", "dashboard", "a1", 30]);
    expect(evalKeys.dashboardAll("a1")).toEqual(["eval", "dashboard", "a1"]);
    expect(agentKeys.versions("a1")).toEqual(["agent-versions", "a1"]);
  });

  it("an agent and a skill with the same id never share a cache entry", () => {
    expect(evalKeys.cases({ kind: "agent", id: "x" })).not.toEqual(evalKeys.cases({ kind: "skill", id: "x" }));
  });

  it("the prefix reaches every owner, run, finding and dashboard key; dashboardAll reaches every range", () => {
    for (const key of [evalKeys.cases(agent), evalKeys.runs(skill), evalKeys.run("r1"), evalKeys.draft("f1"), evalKeys.overview, evalKeys.dashboard("a1", 7)]) {
      expect(key.slice(0, evalKeys.all.length)).toEqual([...evalKeys.all]);
    }
    expect(evalKeys.dashboard("a1", 7).slice(0, evalKeys.dashboardAll("a1").length)).toEqual([...evalKeys.dashboardAll("a1")]);
  });
});

describe("query keys", () => {
  it("keep the values other screens and tests depend on", () => {
    expect(pullKeys.detail("p1")).toEqual(["pull", "p1"]);
    expect(pullKeys.list("r1")).toEqual(["pulls", "r1"]);
    expect(reviewKeys.forPr("p1")).toEqual(["reviews", "p1"]);
    expect(reviewKeys.activeRuns("p1")).toEqual(["pr-active-runs", "p1"]);
    expect(reviewKeys.runs("p1")).toEqual(["pr-runs", "p1"]);
    expect(reviewKeys.trace("run1")).toEqual(["run-trace", "run1"]);
    expect(agentKeys.detail("a1")).toEqual(["agent", "a1"]);
    expect(agentKeys.skills("a1")).toEqual(["agent-skills", "a1"]);
    expect(skillKeys.all).toEqual(["skills"]);
    expect(skillKeys.detail("s1")).toEqual(["skill", "s1"]);
    expect(skillKeys.versions("s1")).toEqual(["skill-versions", "s1"]);
    expect(conventionKeys.list("r1")).toEqual(["conventions", "r1"]);
    expect(repoKeys.all).toEqual(["repos"]);
    expect(settingsKeys.secretsStatus).toEqual(["secrets-status"]);
    expect(intentKeys.forPr("p1")).toEqual(["pr-intent", "p1"]);
    expect(smartDiffKeys.forPr("p1")).toEqual(["smart-diff", "p1"]);
    expect(blastKeys.forPr("p1")).toEqual(["blast", "p1"]);
    expect(blastKeys.all).toEqual(["blast"]);
  });

  it("prefix keys are prefixes of their per-item keys (so invalidation reaches them)", () => {
    expect(pullKeys.list("r1").slice(0, pullKeys.lists.length)).toEqual([...pullKeys.lists]);
    expect(agentKeys.providerModels("openai").slice(0, 1)).toEqual([...agentKeys.providerModelsAll]);
  });
});

describe("ci keys", () => {
  it("keep the values the CI runs page, the agent CI tab and the install mutation share", () => {
    expect(ciKeys.runsAll).toEqual(["ci", "runs"]);
    expect(ciKeys.runs()).toEqual(["ci", "runs", "all"]);
    expect(ciKeys.runs("a1")).toEqual(["ci", "runs", "a1"]);
    expect(ciKeys.installations("a1")).toEqual(["ci", "installations", "a1"]);
  });

  it("the runs prefix reaches both the all-agents and the per-agent list (so a refresh updates both)", () => {
    expect(ciKeys.runs("a1").slice(0, ciKeys.runsAll.length)).toEqual([...ciKeys.runsAll]);
    expect(ciKeys.runs().slice(0, ciKeys.runsAll.length)).toEqual([...ciKeys.runsAll]);
  });
});
