import { describe, it, expect } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import type { CiFile } from "@devdigest/shared";
import { buildExportBody, buildZip, initialWizardState, isValidRepo, wizardReducer } from "./helpers";

const FILES: CiFile[] = [
  { path: ".devdigest/agents/sec.yaml", contents: "name: Sec\n", editable: false },
  { path: ".devdigest/skills/a.md", contents: "# skill", editable: false },
  { path: ".devdigest/memory.jsonl", contents: "", editable: false },
  { path: ".devdigest/runner/index.js", contents: "console.log(1)", editable: false },
  { path: ".github/workflows/devdigest-review.yml", contents: "on: pull_request\n", editable: true },
];

describe("wizardReducer (AC-9, AC-10)", () => {
  it("starts on Target with GitHub Actions, reopened off and an unedited workflow", () => {
    expect(initialWizardState()).toEqual({
      step: 0,
      target: "gha",
      triggers: { reopened: false },
      postAs: "github_review",
      workflowText: null,
      workflowEdited: false,
      repo: "",
      installAction: "open_pr",
    });
  });

  it("a generated workflow replaces the text while it is not edited", () => {
    let s = wizardReducer(initialWizardState(), { type: "generated", workflow: "v1" });
    s = wizardReducer(s, { type: "generated", workflow: "v2" });
    expect(s.workflowText).toBe("v2");
    expect(s.workflowEdited).toBe(false);
  });

  it("editing sets the edited flag and later generated text no longer overwrites it", () => {
    let s = wizardReducer(initialWizardState(), { type: "generated", workflow: "v1" });
    s = wizardReducer(s, { type: "editWorkflow", text: "mine" });
    s = wizardReducer(s, { type: "generated", workflow: "v2" });
    expect(s.workflowEdited).toBe(true);
    expect(s.workflowText).toBe("mine");
  });

  it("Back never goes below Target and Next never above Install", () => {
    expect(wizardReducer(initialWizardState(), { type: "back" }).step).toBe(0);
    let s = initialWizardState();
    for (let i = 0; i < 6; i += 1) s = wizardReducer(s, { type: "next" });
    expect(s.step).toBe(3);
  });

  it("keeps repo and choices across steps (state survives until unmount)", () => {
    let s = wizardReducer(initialWizardState(), { type: "setRepo", value: "acme/x" });
    s = wizardReducer(s, { type: "setReopened", value: true });
    s = wizardReducer(s, { type: "next" });
    s = wizardReducer(s, { type: "back" });
    expect(s.repo).toBe("acme/x");
    expect(s.triggers.reopened).toBe(true);
  });
});

describe("buildExportBody", () => {
  it("always includes opened + synchronize, adds reopened when opted in, and omits an unedited workflow", () => {
    const base = initialWizardState();
    expect(buildExportBody(base, "files").triggers).toEqual(["opened", "synchronize"]);
    expect(buildExportBody(base, "files")).not.toHaveProperty("workflow");
    const withReopen = wizardReducer(base, { type: "setReopened", value: true });
    expect(buildExportBody(withReopen, "files").triggers).toEqual(["opened", "synchronize", "reopened"]);
  });

  it("sends the hand-edited workflow and the repo only for open_pr", () => {
    let s = wizardReducer(initialWizardState(), { type: "setRepo", value: "acme/x" });
    s = wizardReducer(s, { type: "editWorkflow", text: "mine" });
    expect(buildExportBody(s, "open_pr")).toMatchObject({ action: "open_pr", repo: "acme/x", workflow: "mine" });
    expect(buildExportBody(s, "files")).toMatchObject({ action: "files", workflow: "mine" });
    expect(buildExportBody(s, "files")).not.toHaveProperty("repo");
  });
});

describe("isValidRepo", () => {
  it("accepts owner/name and rejects anything else", () => {
    expect(isValidRepo("acme/payments-api")).toBe(true);
    expect(isValidRepo("acme")).toBe(false);
    expect(isValidRepo("acme/x y")).toBe(false);
    expect(isValidRepo("")).toBe(false);
  });
});

describe("buildZip (AC-7, AC-19)", () => {
  it("round-trips exactly the generated paths with their contents", () => {
    const out = unzipSync(buildZip(FILES));
    expect(Object.keys(out).sort()).toEqual(FILES.map((f) => f.path).sort());
    expect(strFromU8(out[".github/workflows/devdigest-review.yml"]!)).toBe("on: pull_request\n");
    expect(strFromU8(out[".devdigest/runner/index.js"]!)).toBe("console.log(1)");
  });
});
