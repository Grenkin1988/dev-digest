import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalCaseDraft, EvalCaseListItem } from "@devdigest/shared";
import evalMessages from "../../../messages/en/eval.json";
import { ApiError } from "@/lib/api";
import { notify } from "@/lib/toast";

const h = vi.hoisted(() => ({
  draft: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  refetch: vi.fn(),
  startAsync: vi.fn(),
  cases: vi.fn(),
}));

vi.mock("@/lib/hooks/eval", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/eval")>()),
  useEvalCaseDraft: h.draft,
  useEvalCases: h.cases,
  useCreateEvalCase: () => ({ mutate: h.create, isPending: false }),
  useUpdateEvalCase: () => ({ mutate: h.update, isPending: false }),
  useStartEvalRun: () => ({ mutateAsync: h.startAsync, isPending: false }),
}));
vi.mock("@/lib/hooks/agents", () => ({
  useAgents: () => ({
    data: [
      { id: "11111111-1111-4111-8111-111111111111", name: "Security reviewer" },
      { id: "22222222-2222-4222-8222-222222222222", name: "Style reviewer" },
    ],
  }),
}));

import { EvalCaseModal } from "./EvalCaseModal";

const AGENT_A = "11111111-1111-4111-8111-111111111111";
const NEW_ID = "66666666-6666-4666-8666-666666666666";
const FINDING_ID = "33333333-3333-4333-8333-333333333333";
const DIFF = "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n a\n+secret\n";

function draft(over: Partial<EvalCaseDraft> = {}): EvalCaseDraft {
  return {
    name: "Hardcoded secret",
    input_diff: DIFF,
    diff_notice: null,
    input_meta: { title: "Add config", body: "Adds the config." },
    expected_output: [
      { kind: "must_find", file: "src/a.ts", start_line: 2, end_line: 2, severity: "CRITICAL", category: "security", title: "Hardcoded secret" },
    ],
    owner_agent_id: AGENT_A,
    existing_case_id: null,
    source_finding_id: FINDING_ID,
    ...over,
  };
}

function ready(d: EvalCaseDraft) {
  h.draft.mockReturnValue({ data: d, isLoading: false, isError: false, refetch: h.refetch });
}

const onClose = vi.fn();

function renderModal() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
      <EvalCaseModal source={{ kind: "finding", findingId: FINDING_ID }} onClose={onClose} />
    </NextIntlClientProvider>,
  );
}

const save = () => screen.getByRole("button", { name: "Save" });

beforeEach(() => {
  h.draft.mockReset();
  h.create.mockReset();
  h.update.mockReset();
  h.startAsync.mockReset();
  h.cases.mockReset();
  h.cases.mockReturnValue({ data: undefined });
  onClose.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EvalCaseModal from a finding", () => {
  it("AC-1: opens prefilled with the name, the diff, the PR meta and one must_find item, saving nothing", () => {
    ready(draft());
    renderModal();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Hardcoded secret");
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveValue(DIFF);
    const expectation = JSON.parse((screen.getByRole("textbox", { name: "Expectation (JSON array)" }) as HTMLTextAreaElement).value);
    expect(expectation).toEqual([
      { kind: "must_find", file: "src/a.ts", start_line: 2, end_line: 2, severity: "CRITICAL", category: "security", title: "Hardcoded secret" },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "PR meta" }));
    expect(screen.getByRole("textbox", { name: "PR title" })).toHaveValue("Add config");
    expect(screen.getByRole("textbox", { name: "PR body" })).toHaveValue("Adds the config.");
    expect(h.create).not.toHaveBeenCalled();
  });

  it("AC-2: a must_not_flag draft needs the confirmation before Save is enabled", () => {
    ready(draft({ expected_output: [{ kind: "must_not_flag", file: "src/a.ts", start_line: 2 }] }));
    renderModal();
    expect(save()).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this must_not_flag item/ }));
    expect(save()).toBeEnabled();
  });

  it("AC-5: preselects the review's agent and saves under it", () => {
    ready(draft());
    renderModal();
    expect(screen.getByRole("combobox", { name: "Owner agent" })).toHaveValue(AGENT_A);
    fireEvent.click(save());
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.create.mock.calls[0]![0]).toMatchObject({
      owner: { kind: "agent", id: AGENT_A },
      body: { name: "Hardcoded secret", input_diff: DIFF, source_finding_id: FINDING_ID },
    });
  });

  it("AC-5: asks for an agent when the review has none, and enables Save once one is picked", () => {
    ready(draft({ owner_agent_id: null }));
    renderModal();
    expect(screen.getByRole("combobox", { name: "Owner agent" })).toHaveValue("");
    expect(screen.getByText("Pick the agent that owns this case.")).toBeInTheDocument();
    expect(save()).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox", { name: "Owner agent" }), { target: { value: "22222222-2222-4222-8222-222222222222" } });
    expect(save()).toBeEnabled();
  });

  it("AC-6: says when the diff does not cover the finding lines and lets the user paste a diff", () => {
    ready(draft({ diff_notice: "lines_not_covered" }));
    renderModal();
    expect(screen.getByText(/does not cover the finding's lines/)).toBeInTheDocument();
    // A pasted diff that covers the expectation item keeps Save enabled (AC-52: an uncovered one disables it).
    const pasted = DIFF.replace("+secret", "+pasted");
    fireEvent.change(screen.getByRole("textbox", { name: "Diff" }), { target: { value: pasted } });
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveValue(pasted);
    expect(save()).toBeEnabled();
  });

  it("AC-6: an empty draft diff (no stored patch) is announced and left for the user to paste", () => {
    ready(draft({ input_diff: null, diff_notice: "no_patch" }));
    renderModal();
    expect(screen.getByText(/no stored patch/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveValue("");
  });

  it("AC-11: warns that a case from this finding already exists and still allows saving", () => {
    ready(draft({ existing_case_id: "44444444-4444-4444-8444-444444444444" }));
    renderModal();
    expect(screen.getByText(/A case from this finding already exists/)).toBeInTheDocument();
    expect(save()).toBeEnabled();
  });

  it("AC-7: shows the server's reason for an unwinnable item and keeps every field", () => {
    ready(draft());
    h.create.mockImplementation((_vars, opts) =>
      opts.onError(
        new ApiError("An expectation item cannot be matched", 400, "invalid_input", {
          fields: { expected_output: ["Item 1: src/a.ts lines 9-9 are not in the diff"] },
        }),
      ),
    );
    renderModal();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "my edited name" } });
    fireEvent.click(save());
    expect(screen.getByText("Item 1: src/a.ts lines 9-9 are not in the diff")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("my edited name");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("AC-10: a duplicate name (409 { field: 'name' }) is shown as a Name error", () => {
    ready(draft());
    h.create.mockImplementation((_vars, opts) =>
      opts.onError(new ApiError("A case with this name already exists for this agent", 409, "conflict", { field: "name" })),
    );
    renderModal();
    fireEvent.click(save());
    expect(screen.getByText("A case with this name already exists for this agent")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("AC-13: any other failure keeps the modal open and every field as typed, and shows the error", () => {
    ready(draft());
    h.create.mockImplementation((_vars, opts) => opts.onError(new ApiError("Server exploded", 500)));
    renderModal();
    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "my notes" } });
    fireEvent.click(save());
    expect(screen.getByRole("alert")).toHaveTextContent("Server exploded");
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("my notes");
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveValue(DIFF);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes after a successful save and on Escape", async () => {
    ready(draft());
    h.create.mockImplementation((_vars, opts) => opts.onSuccess({ id: NEW_ID }));
    renderModal();
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("AC-52: invalid expectation JSON disables Save and says why, without calling the server", () => {
    ready(draft());
    renderModal();
    fireEvent.change(screen.getByRole("textbox", { name: "Expectation (JSON array)" }), { target: { value: "[" } });
    expect(save()).toBeDisabled();
    expect(screen.getAllByText(/Not valid JSON:/).length).toBeGreaterThan(0);
    fireEvent.click(save());
    expect(h.create).not.toHaveBeenCalled();
  });

  it("AC-33: shows a loading state, then an error state with a retry", () => {
    h.draft.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: h.refetch });
    const { unmount } = renderModal();
    expect(screen.getByLabelText("Preparing the case…")).toBeInTheDocument();
    unmount();
    h.draft.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: h.refetch });
    renderModal();
    expect(screen.getByText("Could not build a case from this finding.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(h.refetch).toHaveBeenCalled();
  });
});

describe("EvalCaseModal editing a case (AC-8)", () => {
  const CASE: EvalCaseListItem = {
    last_result: null,
    id: "55555555-5555-4555-8555-555555555555",
    owner_kind: "agent",
    owner_id: AGENT_A,
    name: "existing",
    input_diff: DIFF,
    input_meta: {},
    expected_output: [{ kind: "must_not_flag", file: "src/a.ts", start_line: 2 }],
    notes: "n",
    source_finding_id: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };

  it("loads the stored case, needs no confirmation, and saves through the update call", () => {
    renderEdit();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("existing");
    expect(screen.queryByRole("combobox", { name: "Owner agent" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /I confirm this must_not_flag item/ })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "renamed" } });
    fireEvent.click(save());
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(h.update.mock.calls[0]![0]).toMatchObject({ id: CASE.id, owner: { kind: "agent", id: AGENT_A }, body: { name: "renamed", notes: "n" } });
    expect(h.create).not.toHaveBeenCalled();
  });

  function renderEdit() {
    return render(
      <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
        <EvalCaseModal source={{ kind: "case", owner: { kind: "agent", id: AGENT_A }, caseData: CASE }} onClose={onClose} />
      </NextIntlClientProvider>,
    );
  }
});

const AGENT_OWNER = { kind: "agent", id: AGENT_A } as const;
const SKILL_OWNER = { kind: "skill", id: "77777777-7777-4777-8777-777777777777" } as const;
const HOST = "88888888-8888-4888-8888-888888888888";

const STORED: EvalCaseListItem = {
  id: "55555555-5555-4555-8555-555555555555",
  owner_kind: "agent",
  owner_id: AGENT_A,
  name: "stored case",
  input_diff: DIFF,
  input_meta: {},
  expected_output: [{ kind: "must_find", file: "src/a.ts", start_line: 2 }],
  notes: null,
  source_finding_id: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  last_result: { status: "failed", expected_count: 2, got_count: 1, duration_ms: 4100, cost_usd: 0.003 },
};

function renderSource(source: Parameters<typeof EvalCaseModal>[0]["source"]) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
      <EvalCaseModal source={source} onClose={onClose} />
    </NextIntlClientProvider>,
  );
}

const expectationBox = () => screen.getByRole("textbox", { name: "Expectation (JSON array)" }) as HTMLTextAreaElement;

describe("EvalCaseModal case editor (AC-51, AC-52, AC-53, AC-57, AC-67)", () => {
  it("AC-57: opens empty for a new case, with no owner picker, and saves under the given owner", () => {
    renderSource({ kind: "new", owner: AGENT_OWNER });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveValue("");
    expect(expectationBox()).toHaveValue("[]");
    expect(screen.queryByRole("combobox", { name: "Owner agent" })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "hand made" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Diff" }), { target: { value: DIFF } });
    expect(save()).toBeEnabled();
    fireEvent.click(save());
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.create.mock.calls[0]![0]).toMatchObject({ owner: AGENT_OWNER, body: { name: "hand made", input_diff: DIFF, expected_output: [] } });
  });

  it("AC-57: an empty name or diff is reported on the fields when saving, like SPEC-03 AC-4", () => {
    renderSource({ kind: "new", owner: AGENT_OWNER });
    fireEvent.click(save());
    expect(screen.getByText("Name is required.")).toBeInTheDocument();
    expect(screen.getByText("The diff is required.")).toBeInTheDocument();
    expect(h.create).not.toHaveBeenCalled();
  });

  it("AC-51: the Files tab lists the diff files with additions and deletions, read only", () => {
    renderSource({ kind: "new", owner: AGENT_OWNER });
    fireEvent.change(screen.getByRole("textbox", { name: "Diff" }), {
      target: { value: "diff --git a/src/auth.ts b/src/auth.ts\n--- a/src/auth.ts\n+++ b/src/auth.ts\n@@ -1,2 +1,3 @@\n a\n+b\n+c\n-d\n" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    const list = screen.getByRole("list", { name: "Files in the diff (read only)" });
    expect(list).toHaveTextContent("src/auth.ts");
    expect(list).toHaveTextContent("+2 −1");
    expect(screen.queryByRole("textbox", { name: "Diff" })).toBeNull();
  });

  it("AC-51: an untrusted file name is shown as text, never as markup", () => {
    renderSource({ kind: "new", owner: AGENT_OWNER });
    fireEvent.change(screen.getByRole("textbox", { name: "Diff" }), {
      target: { value: "diff --git a/x b/x\n--- a/x\n+++ b/<img src=x alt=boom>\n@@ -1,1 +1,1 @@\n+a\n" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    expect(screen.getByText("<img src=x alt=boom>")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("AC-52: shows whether the JSON is valid, and keeps Save disabled with the reason for an item outside the diff", () => {
    ready(draft());
    renderModal();
    expect(screen.getByText("✓ Valid JSON")).toBeInTheDocument();
    fireEvent.change(expectationBox(), {
      target: {
        value: JSON.stringify([
          { kind: "must_find", file: "src/a.ts", start_line: 2 },
          { kind: "must_find", file: "src/a.ts", start_line: 40, end_line: 44 },
        ]),
      },
    });
    expect(screen.getByText("✓ Valid JSON")).toBeInTheDocument();
    expect(save()).toBeDisabled();
    expect(screen.getByText("Item 2: lines 40-44 are not in the diff of src/a.ts")).toBeInTheDocument();
    fireEvent.change(expectationBox(), { target: { value: JSON.stringify([{ kind: "must_find", file: "src/a.ts", start_line: 2 }]) } });
    expect(save()).toBeEnabled();
  });

  it("AC-52: names a file that is not in the diff, and broken JSON, as the reason", () => {
    ready(draft());
    renderModal();
    fireEvent.change(expectationBox(), { target: { value: JSON.stringify([{ kind: "must_find", file: "src/zzz.ts", start_line: 1 }]) } });
    expect(save()).toBeDisabled();
    expect(screen.getByText("Item 1: src/zzz.ts is not in the diff.")).toBeInTheDocument();
    fireEvent.change(expectationBox(), { target: { value: "[{" } });
    expect(screen.getAllByText(/^✕ Not valid JSON:/)).toHaveLength(1);
  });

  it("AC-53: Finding skeleton appends a template item and keeps the existing items", () => {
    ready(draft());
    renderModal();
    fireEvent.click(screen.getByRole("button", { name: "Finding skeleton" }));
    const items = JSON.parse(expectationBox().value);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ kind: "must_find", file: "src/a.ts", start_line: 2, title: "Hardcoded secret" });
    expect(items[1]).toEqual({ kind: "must_find", file: "src/a.ts", start_line: 1 });
  });

  it("AC-67: Finding skeleton is disabled with the reason while the expectation is not a JSON array", () => {
    ready(draft());
    renderModal();
    expect(screen.getByRole("button", { name: "Finding skeleton" })).toBeEnabled();
    fireEvent.change(expectationBox(), { target: { value: "{\"kind\":\"must_find\"}" } });
    expect(screen.getByRole("button", { name: "Finding skeleton" })).toBeDisabled();
    expect(screen.getByText("The expectation must be a JSON array")).toBeInTheDocument();
    fireEvent.change(expectationBox(), { target: { value: "[" } });
    expect(screen.getByRole("button", { name: "Finding skeleton" })).toBeDisabled();
  });
});

describe("EvalCaseModal last result and runs (AC-54, AC-55, AC-69)", () => {
  it("AC-54: shows the last result with expected N, got M, duration and cost", () => {
    renderSource({ kind: "case", owner: AGENT_OWNER, caseData: STORED });
    expect(screen.getByText(/failed · expected 2, got 1 · 4\.1 s · \$0\.003/)).toBeInTheDocument();
  });

  it("AC-54: shows 'never run' for a case without a result, and prefers the live list item", () => {
    renderSource({ kind: "case", owner: AGENT_OWNER, caseData: { ...STORED, last_result: null } });
    expect(screen.getByText(/never run/)).toBeInTheDocument();
    cleanup();
    h.cases.mockReturnValue({
      data: [{ ...STORED, last_result: { status: "passed", expected_count: 1, got_count: 1, duration_ms: 900, cost_usd: null } }],
    });
    renderSource({ kind: "case", owner: AGENT_OWNER, caseData: { ...STORED, last_result: null } });
    expect(screen.getByText(/passed · expected 1, got 1 · 0\.9 s · —/)).toBeInTheDocument();
  });

  it("AC-55: Run case starts a single-case run of the stored case for the owner", async () => {
    h.startAsync.mockResolvedValue({ run_id: "r1", status: "queued" });
    renderSource({ kind: "case", owner: AGENT_OWNER, caseData: STORED });
    fireEvent.click(screen.getByRole("button", { name: "Run case" }));
    await waitFor(() => expect(h.startAsync).toHaveBeenCalledTimes(1));
    expect(h.startAsync.mock.calls[0]![0]).toEqual({ owner: AGENT_OWNER, caseId: STORED.id });
  });

  it("AC-55: a skill case needs a host agent to run, and sends it once there is one", async () => {
    h.startAsync.mockResolvedValue({ run_id: "r1", status: "queued" });
    const skillCase = { ...STORED, owner_kind: "skill" as const, owner_id: SKILL_OWNER.id };
    renderSource({ kind: "case", owner: SKILL_OWNER, caseData: skillCase });
    expect(screen.getByRole("button", { name: "Run case" })).toBeDisabled();
    expect(screen.getByText("Pick a host agent")).toBeInTheDocument();
    cleanup();
    renderSource({ kind: "case", owner: SKILL_OWNER, caseData: skillCase, hostAgentId: HOST });
    fireEvent.click(screen.getByRole("button", { name: "Run case" }));
    await waitFor(() => expect(h.startAsync).toHaveBeenCalledTimes(1));
    expect(h.startAsync.mock.calls[0]![0]).toEqual({ owner: SKILL_OWNER, caseId: STORED.id, hostAgentId: HOST });
  });

  it("AC-55: Run on save saves the case, then starts a single-case run of it, then closes", async () => {
    h.create.mockImplementation((_vars, opts) => opts.onSuccess({ id: NEW_ID }));
    h.startAsync.mockResolvedValue({ run_id: "r1", status: "queued" });
    renderSource({ kind: "new", owner: AGENT_OWNER });
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "n" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Diff" }), { target: { value: DIFF } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Run on save" }));
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(h.startAsync.mock.calls[0]![0]).toEqual({ owner: AGENT_OWNER, caseId: NEW_ID });
  });

  it("AC-69: Run on save while a run is active keeps the case saved, closes the modal and toasts", async () => {
    const toast = vi.spyOn(notify, "toast").mockImplementation(() => {});
    h.update.mockImplementation((_vars, opts) => opts.onSuccess());
    h.startAsync.mockRejectedValue(new ApiError("A run is already active", 409, "conflict", { active_run_id: "r0" }));
    renderSource({ kind: "case", owner: AGENT_OWNER, caseData: STORED });
    fireEvent.click(screen.getByRole("checkbox", { name: "Run on save" }));
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith("A run is already in progress. The case is saved.", "info");
  });
});
