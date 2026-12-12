import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalCaseDraft, EvalCaseDto } from "@devdigest/shared";
import evalMessages from "../../../messages/en/eval.json";
import { ApiError } from "@/lib/api";

const h = vi.hoisted(() => ({
  draft: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock("@/lib/hooks/eval", () => ({
  useEvalCaseDraft: h.draft,
  useCreateEvalCase: () => ({ mutate: h.create, isPending: false }),
  useUpdateEvalCase: () => ({ mutate: h.update, isPending: false }),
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
  onClose.mockReset();
});
afterEach(cleanup);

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
      agentId: AGENT_A,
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
    fireEvent.change(screen.getByRole("textbox", { name: "Diff" }), { target: { value: "pasted" } });
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveValue("pasted");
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

  it("closes after a successful save and on Escape", () => {
    ready(draft());
    h.create.mockImplementation((_vars, opts) => opts.onSuccess());
    renderModal();
    fireEvent.click(save());
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid expectation JSON on the field without calling the server", () => {
    ready(draft());
    renderModal();
    fireEvent.change(screen.getByRole("textbox", { name: "Expectation (JSON array)" }), { target: { value: "[" } });
    fireEvent.click(save());
    expect(screen.getByText("The expectation is not valid JSON.")).toBeInTheDocument();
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
  const CASE: EvalCaseDto = {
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
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "renamed" } });
    fireEvent.click(save());
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(h.update.mock.calls[0]![0]).toMatchObject({ id: CASE.id, agentId: AGENT_A, body: { name: "renamed", notes: "n" } });
    expect(h.create).not.toHaveBeenCalled();
  });

  function renderEdit() {
    return render(
      <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
        <EvalCaseModal source={{ kind: "case", agentId: AGENT_A, caseData: CASE }} onClose={onClose} />
      </NextIntlClientProvider>,
    );
  }
});
