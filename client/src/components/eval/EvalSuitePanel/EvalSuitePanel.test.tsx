import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalCaseListItem, EvalSuiteRun } from "@devdigest/shared";
import evalMessages from "../../../../messages/en/eval.json";
import commonMessages from "../../../../messages/en/common.json";
import { ApiError } from "@/lib/api";
import { notify } from "@/lib/toast";

const h = vi.hoisted(() => ({
  runs: vi.fn(),
  cases: vi.fn(),
  startMutate: vi.fn(),
}));

vi.mock("@/lib/hooks/eval", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/eval")>()),
  useEvalRuns: h.runs,
  useEvalCases: h.cases,
  useEvalRun: () => ({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() }),
  useStartEvalRun: () => ({ mutate: h.startMutate, mutateAsync: vi.fn(), isPending: false }),
  useDeleteEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
  useCreateEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/agents", () => ({
  useAgents: () => ({ data: [] }),
  useAgentVersions: () => ({ data: [] }),
  usePromoteAgentVersion: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { EvalSuitePanel } from "./EvalSuitePanel";

const NOW = new Date("2026-12-10T12:00:00Z");
const AGENT_OWNER = { kind: "agent", id: "ag1" } as const;
const SKILL_OWNER = { kind: "skill", id: "sk1" } as const;

let n = 0;
function run(over: Partial<EvalSuiteRun> = {}): EvalSuiteRun {
  n += 1;
  return {
    id: `run-${n}`,
    owner_kind: "agent",
    owner_id: "ag1",
    scope: "full",
    status: "done",
    progress: { done: 4, total: 4 },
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
    passed: 3,
    scored: 4,
    cost_usd: 0.01,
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
    expected_output: [{ kind: "must_find", file: "src/a.ts", start_line: 2 }],
    notes: null,
    source_finding_id: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_result: null,
    ...over,
  };
}

function setup(runs: EvalSuiteRun[], cases: EvalCaseListItem[]) {
  h.runs.mockReturnValue({ data: runs, isLoading: false, isError: false, refetch: vi.fn() });
  h.cases.mockReturnValue({ data: cases, isLoading: false, isError: false, refetch: vi.fn() });
}

const tree = (props: Partial<React.ComponentProps<typeof EvalSuitePanel>> = {}) => (
  <NextIntlClientProvider locale="en" now={NOW} timeZone="UTC" messages={{ eval: evalMessages, common: commonMessages }}>
    <EvalSuitePanel owner={AGENT_OWNER} features={{ metrics: true, compare: true }} {...props} />
  </NextIntlClientProvider>
);

beforeEach(() => {
  h.runs.mockReset();
  h.cases.mockReset();
  h.startMutate.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EvalSuitePanel new case and single-case runs (AC-55, AC-57)", () => {
  it("AC-57: New eval case opens the case modal empty, even when the owner has no case yet", () => {
    setup([], []);
    render(tree());
    fireEvent.click(screen.getByRole("button", { name: "New eval case" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveValue("");
  });

  it("AC-55: the run action of a case starts a single-case run of exactly that case", () => {
    setup([], [aCase({ id: "c1" }), aCase({ id: "c2", name: "second" })]);
    render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Run case second" }));
    expect(h.startMutate).toHaveBeenCalledTimes(1);
    expect(h.startMutate.mock.calls[0]![0]).toEqual({ owner: AGENT_OWNER, caseId: "c2" });
  });

  it("AC-56: per-case run actions are disabled while a run is active, as is the full run", () => {
    setup([run({ status: "running", progress: { done: 1, total: 4 } })], [aCase()]);
    render(tree());
    expect(screen.getByRole("button", { name: "Run case stripe-key-leak" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Run eval" })).toBeDisabled();
    expect(screen.getByText("Running 1/4 cases…")).toBeInTheDocument();
  });

  it("AC-56: a 409 from the start (a run already in progress) becomes a toast, not a crash", () => {
    const toast = vi.spyOn(notify, "toast").mockImplementation(() => {});
    setup([], [aCase()]);
    h.startMutate.mockImplementation((_input, opts) => opts.onError(new ApiError("active", 409, "conflict", { active_run_id: "r0" })));
    render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Run case stripe-key-leak" }));
    expect(toast).toHaveBeenCalledWith("A run is already in progress. Wait for it to finish.", "info");
  });
});

describe("EvalSuitePanel history, pass count and metrics (AC-56, AC-58)", () => {
  it("AC-56: marks a single-case run in the history, and it never changes the tiles or Pass x/N", () => {
    const counted = run({ recall: 0.75, passed: 3, scored: 4, ran_at: "2026-12-08T10:00:00Z" });
    const single = run({ scope: "single_case", recall: 0.1, passed: 0, scored: 1, ran_at: "2026-12-09T10:00:00Z" });
    setup([single, counted], [aCase()]);
    render(tree());
    const rows = screen.getAllByTestId("eval-run-row");
    expect(within(rows[0]!).getByText("single case")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("full")).toBeInTheDocument();
    expect(within(screen.getByTestId("tile-recall")).getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("Pass 3/4")).toBeInTheDocument();
  });

  it("AC-58: a skill panel has the case list, history and Pass x/N but no metric tiles and no Compare", () => {
    const counted = run({ owner_kind: "skill", owner_id: "sk1", host_agent_id: "h1", skill_versions: [{ skill_id: "sk1", version: 4 }] });
    setup([counted], [aCase({ owner_kind: "skill", owner_id: "sk1" })]);
    render(tree({ owner: SKILL_OWNER, features: { metrics: false, compare: false }, hostAgentId: "h1" }));
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeEnabled();
    expect(screen.getByText("Pass 3/4")).toBeInTheDocument();
    expect(screen.queryByTestId("metric-tiles")).toBeNull();
    expect(screen.queryByRole("button", { name: "Compare" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Host v" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Skill v" })).toBeInTheDocument();
  });

  it("AC-59: without a host agent a skill cannot run all or one case, and the panel says why", () => {
    setup([], [aCase({ owner_kind: "skill", owner_id: "sk1" })]);
    render(tree({ owner: SKILL_OWNER, features: { metrics: false, compare: false } }));
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Run case stripe-key-leak" })).toBeDisabled();
    expect(screen.getByText("Pick a host agent")).toBeInTheDocument();
  });

  it("AC-59: with a host agent the full run request carries it", () => {
    setup([], [aCase({ owner_kind: "skill", owner_id: "sk1" })]);
    render(tree({ owner: SKILL_OWNER, features: { metrics: false, compare: false }, hostAgentId: "h1" }));
    fireEvent.click(screen.getByRole("button", { name: "Run all evals" }));
    expect(h.startMutate.mock.calls[0]![0]).toEqual({ owner: SKILL_OWNER, hostAgentId: "h1" });
  });
});
