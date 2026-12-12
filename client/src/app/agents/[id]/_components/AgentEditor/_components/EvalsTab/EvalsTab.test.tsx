import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, EvalCaseListItem, EvalSuiteRun, EvalSuiteRunDetail } from "@devdigest/shared";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import commonMessages from "../../../../../../../../messages/en/common.json";
import { notify } from "@/lib/toast";

const h = vi.hoisted(() => ({
  runs: vi.fn(),
  cases: vi.fn(),
  run: vi.fn(),
  startMutate: vi.fn(),
  delMutate: vi.fn(),
  refetchRuns: vi.fn(),
  refetchCases: vi.fn(),
}));

vi.mock("@/lib/hooks/eval", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/eval")>()),
  useEvalRuns: h.runs,
  useEvalCases: h.cases,
  useEvalRun: h.run,
  useStartEvalRun: () => ({ mutate: h.startMutate, isPending: false }),
  useDeleteEvalCase: () => ({ mutate: h.delMutate, isPending: false }),
  useCreateEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/hooks/agents", () => ({
  useAgentVersions: () => ({ data: [{ agent_id: "ag1", version: 2, created_at: "2026-12-01T00:00:00Z" }] }),
  usePromoteAgentVersion: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { EvalsTab } from "./EvalsTab";

const AGENT = { id: "ag1", name: "Security reviewer", version: 2 } as Agent;
const OWNER = { kind: "agent", id: "ag1" };
const NOW = new Date("2026-12-10T12:00:00Z");

let n = 0;
function run(over: Partial<EvalSuiteRun> = {}): EvalSuiteRun {
  n += 1;
  return {
    id: `run-${n}`,
    owner_kind: "agent",
    owner_id: "ag1",
    scope: "full",
    status: "done",
    progress: { done: 8, total: 8 },
    dataset_version: 3,
    agent_version: 2,
    skill_versions: [],
    provider: "mock",
    model: "model-x",
    strategy: "single_pass",
    recall: 0.75,
    precision: 0.6,
    citation_accuracy: 1,
    invalid_citations: 0,
    passed: 6,
    scored: 8,
    cost_usd: 0.0123,
    duration_ms: 1000,
    ran_at: "2026-12-09T10:00:00Z",
    error: null,
    host_agent_id: null,
    ...over,
  };
}

const DIFF = "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n a\n+b\n";
function aCase(over: Partial<EvalCaseListItem> = {}): EvalCaseListItem {
  return {
    id: "c1",
    owner_kind: "agent",
    owner_id: "ag1",
    name: "stripe-key-leak",
    input_diff: DIFF,
    input_meta: {},
    expected_output: [{ kind: "must_find", file: "src/a.ts", start_line: 2, severity: "CRITICAL", category: "security" }],
    notes: null,
    source_finding_id: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_result: null,
    ...over,
  };
}

function ok<T>(data: T) {
  return { data, isLoading: false, isError: false, refetch: vi.fn() };
}

function setup(runs: EvalSuiteRun[] | "loading" | "error", cases: EvalCaseListItem[] | "loading" | "error") {
  h.runs.mockReturnValue(
    runs === "loading"
      ? { data: undefined, isLoading: true, isError: false, refetch: h.refetchRuns }
      : runs === "error"
        ? { data: undefined, isLoading: false, isError: true, refetch: h.refetchRuns }
        : { ...ok(runs), refetch: h.refetchRuns },
  );
  h.cases.mockReturnValue(
    cases === "loading"
      ? { data: undefined, isLoading: true, isError: false, refetch: h.refetchCases }
      : cases === "error"
        ? { data: undefined, isLoading: false, isError: true, refetch: h.refetchCases }
        : { ...ok(cases), refetch: h.refetchCases },
  );
}

const tree = () => (
  <NextIntlClientProvider locale="en" now={NOW} timeZone="UTC" messages={{ eval: evalMessages, common: commonMessages }}>
    <EvalsTab agent={AGENT} />
  </NextIntlClientProvider>
);

beforeEach(() => {
  for (const m of [h.runs, h.cases, h.run, h.startMutate, h.delMutate, h.refetchRuns, h.refetchCases]) m.mockReset();
  h.run.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EvalsTab states (AC-33)", () => {
  it("shows loading placeholders and no empty message while loading", () => {
    setup("loading", "loading");
    render(tree());
    expect(screen.queryByText("No eval cases yet")).toBeNull();
    expect(screen.queryByText("No runs yet. Run the eval to see results here.")).toBeNull();
  });

  it("shows an error with a retry for the runs and for the cases", () => {
    setup("error", "error");
    render(tree());
    expect(screen.getByText("Could not load the run history.")).toBeInTheDocument();
    expect(screen.getByText("Could not load the eval cases.")).toBeInTheDocument();
    const retries = screen.getAllByRole("button", { name: /retry/i });
    fireEvent.click(retries[0]!);
    fireEvent.click(retries[1]!);
    expect(h.refetchRuns).toHaveBeenCalled();
    expect(h.refetchCases).toHaveBeenCalled();
  });

  it("shows empty states and keeps Run eval disabled with no cases", () => {
    setup([], []);
    render(tree());
    expect(screen.getByText("No eval cases yet")).toBeInTheDocument();
    expect(screen.getByText("No finished run yet. Metrics appear after the first run.")).toBeInTheDocument();
    expect(screen.getByText("No runs yet. Run the eval to see results here.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run eval" })).toBeDisabled();
  });
});

describe("EvalsTab metrics (AC-27)", () => {
  it("shows the latest counted run's tiles with signed deltas against the previous counted run", () => {
    const latest = run({ recall: 0.75, precision: 0.6, citation_accuracy: 1, invalid_citations: 0, passed: 6, scored: 8 });
    const prev = run({ recall: 0.7, precision: 0.7, citation_accuracy: 1, invalid_citations: 2, passed: 5, scored: 8 });
    setup([run({ status: "failed", recall: null }), latest, prev], [aCase()]);
    render(tree());
    const tile = (k: string) => within(screen.getByTestId(`tile-${k}`));
    expect(tile("recall").getByText("75%")).toBeInTheDocument();
    expect(tile("recall").getByText("▲ +5 pts")).toBeInTheDocument();
    expect(tile("precision").getByText("60%")).toBeInTheDocument();
    expect(tile("precision").getByText("▼ −10 pts")).toBeInTheDocument();
    expect(tile("citation").getByText("Citation accuracy (grounding)")).toBeInTheDocument();
    expect(tile("citation").getByText("= no change")).toBeInTheDocument();
    expect(tile("invalid").getByText("▼ −2")).toBeInTheDocument();
    expect(tile("pass").getByText("6/8")).toBeInTheDocument();
    expect(tile("pass").getByText("▲ +12 pts")).toBeInTheDocument();
  });

  it("shows n/a for a null metric and says there is no previous run for the first one", () => {
    setup([run({ recall: null, precision: null })], [aCase()]);
    render(tree());
    expect(within(screen.getByTestId("tile-recall")).getByText("n/a")).toBeInTheDocument();
    expect(within(screen.getByTestId("tile-recall")).getByText("no previous run")).toBeInTheDocument();
    expect(within(screen.getByTestId("tile-precision")).getByText("n/a")).toBeInTheDocument();
  });
});

describe("EvalsTab case list (AC-28, AC-8, AC-9)", () => {
  it("lists name, result line, severity·category badge or empty [], and the last status", () => {
    setup(
      [],
      [
        aCase({ id: "c1", name: "case-ran", last_result: { status: "failed", expected_count: 2, got_count: 1, duration_ms: 1000, cost_usd: null } }),
        aCase({ id: "c2", name: "case-empty", expected_output: [] }),
      ],
    );
    render(tree());
    const [ran, empty] = screen.getAllByTestId("eval-case-row");
    expect(ran).toHaveTextContent("case-ran");
    expect(ran).toHaveTextContent("expected 2 findings, got 1");
    expect(ran).toHaveTextContent("CRITICAL·security");
    expect(ran).toHaveTextContent("failed");
    expect(empty).toHaveTextContent("empty []");
    expect(empty).toHaveTextContent("never run");
  });

  it("edit opens the case modal for that case", () => {
    setup([], [aCase()]);
    render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Edit case stripe-key-leak" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Edit eval case")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("stripe-key-leak");
  });

  it("delete asks first and only deletes after confirming", async () => {
    setup([], [aCase()]);
    render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Delete case stripe-key-leak" }));
    expect(screen.getByText("Delete case “stripe-key-leak”?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(h.delMutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete case stripe-key-leak" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await vi.waitFor(() => expect(h.delMutate).toHaveBeenCalledTimes(1));
    expect(h.delMutate.mock.calls[0]![0]).toEqual({ id: "c1", owner: OWNER });
  });
});

describe("EvalsTab run (AC-26)", () => {
  it("starts a run for the agent", () => {
    setup([], [aCase()]);
    render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Run eval" }));
    expect(h.startMutate).toHaveBeenCalledWith({ owner: OWNER }, expect.any(Object));
  });

  it("shows k/N progress in a live region and blocks a second run while one is active", () => {
    setup([run({ status: "running", progress: { done: 3, total: 8 } })], [aCase()]);
    render(tree());
    expect(screen.getByRole("status")).toHaveTextContent("Running 3/8 cases…");
    expect(screen.getByRole("button", { name: "Run eval" })).toBeDisabled();
  });

  it("toasts when a run leaves an active state", () => {
    const toast = vi.spyOn(notify, "toast").mockImplementation(() => {});
    const active = run({ status: "running", progress: { done: 7, total: 8 } });
    setup([active], [aCase()]);
    const { rerender } = render(tree());
    expect(toast).not.toHaveBeenCalled();
    setup([{ ...active, status: "done", progress: { done: 8, total: 8 } }], [aCase()]);
    rerender(tree());
    expect(toast).toHaveBeenCalledWith("Eval run finished.", "success");
    // The same finished run does not toast again on the next render.
    rerender(tree());
    expect(toast).toHaveBeenCalledTimes(1);
  });
});

describe("EvalsTab history and compare (AC-29, AC-30, AC-31, AC-25)", () => {
  const older = run({ id: "r-old", ran_at: "2026-12-01T10:00:00Z", dataset_version: 2, agent_version: 1, cost_usd: null });
  const newer = run({ id: "r-new", ran_at: "2026-12-05T10:00:00Z", dataset_version: 3, agent_version: 2, cost_usd: 0.0123 });
  const detail = (id: string, prompt: string): { data: EvalSuiteRunDetail; isLoading: false; isError: false; refetch: () => void } => ({
    data: { ...(id === "r-old" ? older : newer), system_prompt: prompt, case_results: [] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });

  it("lists runs with cost, showing — for an unknown cost, and enables Compare at exactly two", () => {
    setup([newer, older], [aCase()]);
    render(tree());
    const rows = screen.getAllByTestId("eval-run-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("$0.012");
    expect(rows[1]).toHaveTextContent("—");
    expect(rows[1]).not.toHaveTextContent("$0");
    const compare = screen.getByRole("button", { name: "Compare" });
    expect(compare).toBeDisabled();
    const boxes = screen.getAllByRole("checkbox");
    fireEvent.click(boxes[0]!);
    expect(compare).toBeDisabled();
    fireEvent.click(boxes[1]!);
    expect(compare).toBeEnabled();
    fireEvent.click(boxes[0]!);
    expect(compare).toBeDisabled();
  });

  it("compares two runs: metrics, versions, the different-dataset warning and the prompt diff", () => {
    h.run.mockImplementation((id: string) => detail(id, id === "r-old" ? "line one\nold line" : "line one\nnew line"));
    setup([newer, older], [aCase()]);
    render(tree());
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    const view = within(screen.getByRole("region", { name: "Compare runs" }));
    expect(view.getByRole("alert")).toHaveTextContent("different case sets (dataset v2 vs v3)");
    expect(view.getByText("Agent v1 · Dataset v2")).toBeInTheDocument();
    expect(view.getByText("Agent v2 · Dataset v3")).toBeInTheDocument();
    const diff = within(view.getByTestId("prompt-diff"));
    expect(diff.getByText("old line")).toBeInTheDocument();
    expect(diff.getByText("new line")).toBeInTheDocument();
  });

  it("shows no warning when both runs used the same dataset version", () => {
    const a = run({ id: "r-a", dataset_version: 3 });
    const b = run({ id: "r-b", dataset_version: 3 });
    h.run.mockImplementation((id: string) => ({
      data: { ...(id === "r-a" ? a : b), system_prompt: "same", case_results: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }));
    setup([a, b], [aCase()]);
    render(tree());
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    const view = within(screen.getByRole("region", { name: "Compare runs" }));
    expect(view.queryByRole("alert")).toBeNull();
    expect(view.getByText("The two system prompts are identical.")).toBeInTheDocument();
  });
});

describe("EvalsTab case result (AC-32)", () => {
  it("shows expected vs actual, the matched pairs and each dropped finding with its reason", () => {
    const finding = { file: "src/a.ts", start_line: 2, end_line: 2, severity: "CRITICAL", category: "security", title: "Hardcoded key", rationale: "<b>not html</b>" };
    const r = run({ id: "r-res" });
    h.run.mockReturnValue({
      data: {
        ...r,
        system_prompt: "p",
        case_results: [
          {
            case_id: "c1",
            position: 0,
            case_name: "stripe-key-leak",
            expectation: [{ kind: "must_find", file: "src/a.ts", start_line: 2, title: "Expected key" }],
            status: "failed",
            kept: [finding],
            dropped: [{ finding: { ...finding, title: "Ghost", file: "src/x.ts" }, reason: "file not in diff" }],
            matches: [{ item_index: 0, finding_index: 0 }],
            tokens_in: 1,
            tokens_out: 1,
            cost_usd: null,
            duration_ms: 5,
            error: null,
          },
        ],
      } satisfies EvalSuiteRunDetail,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    setup([r], [aCase()]);
    render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Results" }));
    fireEvent.click(screen.getByRole("button", { name: "View result for stripe-key-leak" }));
    const view = within(screen.getByTestId("case-result"));
    expect(view.getByText(/Expected key/)).toBeInTheDocument();
    expect(view.getByText(/Hardcoded key/)).toBeInTheDocument();
    // Model text is shown as plain text, never parsed as HTML.
    expect(view.getByText("<b>not html</b>")).toBeInTheDocument();
    expect(view.getByText("1 ↔ 1")).toBeInTheDocument();
    expect(view.getByText(/Ghost/)).toBeInTheDocument();
    expect(view.getByText("Dropped: file not in diff")).toBeInTheDocument();
  });
});
