import { describe, it, expect } from "vitest";
import type { EvalCaseDraft } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import {
  buildSaveBody,
  canSave,
  draftToForm,
  fieldErrorsFromApi,
  groupFieldErrors,
  hasMustNotFlag,
  type CaseFormState,
} from "./helpers";

const MSGS = { nameRequired: "name!", diffRequired: "diff!", invalidJson: "json!", notArray: "array!" };
const DIFF = "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n a\n+b\n";
const MUST_FIND = [{ kind: "must_find", file: "src/a.ts", start_line: 2, end_line: 2, severity: "CRITICAL", category: "security", title: "T" }];

function form(over: Partial<CaseFormState> = {}): CaseFormState {
  return {
    name: "case one",
    ownerAgentId: "agent-1",
    inputDiff: DIFF,
    metaTitle: "",
    metaBody: "",
    expectation: JSON.stringify(MUST_FIND),
    notes: "",
    confirmed: false,
    ...over,
  };
}

describe("draftToForm (AC-1, AC-2, AC-5, AC-6)", () => {
  const draft: EvalCaseDraft = {
    name: "Hardcoded key",
    input_diff: null,
    diff_notice: "no_patch",
    input_meta: { title: "PR title", body: "PR body" },
    expected_output: [{ kind: "must_not_flag", file: "src/a.ts", start_line: 3 }],
    owner_agent_id: null,
    existing_case_id: null,
    source_finding_id: "00000000-0000-4000-8000-000000000001",
  };

  it("fills the inputs from the draft, leaving the diff and the owner empty when unknown", () => {
    const f = draftToForm(draft);
    expect(f.name).toBe("Hardcoded key");
    expect(f.inputDiff).toBe("");
    expect(f.ownerAgentId).toBe("");
    expect(f.metaTitle).toBe("PR title");
    expect(JSON.parse(f.expectation)).toEqual(draft.expected_output);
    expect(f.confirmed).toBe(false);
  });

  it("preselects the draft's owner agent", () => {
    expect(draftToForm({ ...draft, owner_agent_id: "11111111-1111-4111-8111-111111111111" }).ownerAgentId).toBe(
      "11111111-1111-4111-8111-111111111111",
    );
  });
});

describe("buildSaveBody", () => {
  it("builds the request body, dropping empty PR meta and turning blank notes into null", () => {
    const res = buildSaveBody(form(), { sourceFindingId: "00000000-0000-4000-8000-000000000001" }, MSGS);
    expect(res).toEqual({
      ok: true,
      body: {
        name: "case one",
        input_diff: DIFF,
        input_meta: {},
        expected_output: MUST_FIND,
        notes: null,
        source_finding_id: "00000000-0000-4000-8000-000000000001",
      },
    });
  });

  it("omits the source finding when editing", () => {
    const res = buildSaveBody(form({ metaTitle: "T", notes: "n" }), { sourceFindingId: null }, MSGS);
    expect(res.ok && "source_finding_id" in res.body).toBe(false);
    expect(res.ok && res.body.input_meta).toEqual({ title: "T" });
  });

  it("reports a blank name, a blank diff and unparseable JSON on their own fields", () => {
    const res = buildSaveBody(form({ name: "  ", inputDiff: "", expectation: "[" }), { sourceFindingId: null }, MSGS);
    expect(res).toEqual({
      ok: false,
      errors: { name: ["name!"], input_diff: ["diff!"], expected_output: ["json!"] },
    });
  });

  it("rejects an expectation that is JSON but not an array", () => {
    const res = buildSaveBody(form({ expectation: "{}" }), { sourceFindingId: null }, MSGS);
    expect(res).toEqual({ ok: false, errors: { expected_output: ["array!"] } });
  });

  it("maps a contract violation (item without a file) to the expectation field", () => {
    const res = buildSaveBody(form({ expectation: '[{"kind":"must_find","start_line":1}]' }), { sourceFindingId: null }, MSGS);
    expect(res.ok).toBe(false);
    expect(!res.ok && Object.keys(res.errors)).toEqual(["expected_output"]);
  });
});

describe("hasMustNotFlag / canSave (AC-2, AC-5)", () => {
  const mustNot = JSON.stringify([{ kind: "must_not_flag", file: "src/a.ts", start_line: 1 }]);

  it("detects a must_not_flag item and tolerates broken JSON", () => {
    expect(hasMustNotFlag(mustNot)).toBe(true);
    expect(hasMustNotFlag(JSON.stringify(MUST_FIND))).toBe(false);
    expect(hasMustNotFlag("nope")).toBe(false);
  });

  it("needs an owner agent", () => {
    expect(canSave(form({ ownerAgentId: "" }), { needsConfirm: false, busy: false })).toBe(false);
    expect(canSave(form(), { needsConfirm: false, busy: false })).toBe(true);
  });

  it("needs the confirmation of a must_not_flag item only when asked to", () => {
    expect(canSave(form({ expectation: mustNot }), { needsConfirm: true, busy: false })).toBe(false);
    expect(canSave(form({ expectation: mustNot, confirmed: true }), { needsConfirm: true, busy: false })).toBe(true);
    expect(canSave(form({ expectation: mustNot }), { needsConfirm: false, busy: false })).toBe(true);
  });

  it("is off while a save is in flight", () => {
    expect(canSave(form(), { needsConfirm: false, busy: true })).toBe(false);
  });
});

describe("server errors to field errors (AC-7, AC-10, AC-13)", () => {
  it("groups dotted contract paths under the field that shows them", () => {
    expect(
      groupFieldErrors({ name: ["a"], "expected_output.0.file": ["b"], "input_meta.body": ["c"], _: ["d"] }),
    ).toEqual({ name: ["a"], expected_output: ["b"], input_meta: ["c"], form: ["d"] });
  });

  it("reads a 400 with details.fields (an item that cannot be matched)", () => {
    const err = new ApiError("An expectation item cannot be matched", 400, "invalid_input", {
      fields: { expected_output: ["Item 1: src/x.ts is not in the diff"] },
    });
    expect(fieldErrorsFromApi(err)).toEqual({ expected_output: ["Item 1: src/x.ts is not in the diff"] });
  });

  it("reads a 409 { field: 'name' } as a Name error", () => {
    const err = new ApiError("A case with this name already exists", 409, "conflict", { field: "name" });
    expect(fieldErrorsFromApi(err)).toEqual({ name: ["A case with this name already exists"] });
  });

  it("returns null for other failures so the form keeps its fields and shows the message", () => {
    expect(fieldErrorsFromApi(new ApiError("boom", 500))).toBeNull();
    expect(fieldErrorsFromApi(new ApiError("conflict", 409, "conflict", { active_run_id: "r" }))).toBeNull();
    expect(fieldErrorsFromApi(new Error("x"))).toBeNull();
  });
});
