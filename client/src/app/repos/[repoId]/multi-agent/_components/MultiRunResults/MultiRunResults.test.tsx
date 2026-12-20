/* MultiRunResults — AC-20 (UI), AC-25, AC-26, AC-28 to AC-38, AC-45.
   fetch and EventSource are the only data fakes; the drawer and eval modal are
   stubbed (they have their own tests) so their props can be asserted. */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MultiAgentRun, MultiRunColumn, MultiRunFinding } from "@devdigest/shared";
import multiAgent from "../../../../../../../messages/en/multiAgent.json";
import prReview from "../../../../../../../messages/en/prReview.json";
import { notify } from "@/lib/toast";

vi.mock("@/components/run-trace-drawer", () => ({
  default: (p: { runId: string; agentName?: string | null; running?: boolean; toastErrors?: boolean; findings?: { title: string }[] }) => (
    <div
      data-testid="drawer"
      data-run={p.runId}
      data-agent={p.agentName ?? ""}
      data-running={String(p.running)}
      data-toast={String(p.toastErrors)}
    >
      {(p.findings ?? []).map((f) => f.title).join("|")}
    </div>
  ),
}));
vi.mock("@/components/eval-case-modal", () => ({
  EvalCaseModal: ({ source }: { source: { findingId: string } }) => <div data-testid="eval-modal">{source.findingId}</div>,
}));

import { MultiRunResults } from "./MultiRunResults";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener() {}
  close() {}
}

const finding = (over: Partial<MultiRunFinding> & Pick<MultiRunFinding, "id" | "title" | "run_id">): MultiRunFinding => ({
  severity: "WARNING",
  category: "performance",
  file: "src/a.ts",
  start_line: 10,
  end_line: 14,
  rationale: "Retries forever.",
  suggestion: "Cap the retries.",
  confidence: 0.82,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "rev1",
  accepted_at: null,
  dismissed_at: null,
  agent_id: "a-arch",
  ...over,
});

const LONG = "L".repeat(120);
const col = (over: Partial<MultiRunColumn> & Pick<MultiRunColumn, "run_id">): MultiRunColumn => ({
  agent_id: "a-" + over.run_id,
  agent_name: "Agent " + over.run_id,
  status: "done",
  error: null,
  duration_ms: 1000,
  cost_usd: 0.01,
  findings: [],
  ...over,
});

function run(columns: MultiRunColumn[], over: Partial<MultiAgentRun> = {}): MultiAgentRun {
  return {
    id: "mr1",
    pr_id: "pr1",
    pr_number: 482,
    ran_at: "2026-12-19T10:00:00Z",
    agent_count: columns.length,
    total_duration_ms: 8100,
    total_cost_usd: 0.031,
    columns,
    groups: [],
    ...over,
  };
}

const DONE_RUN = run(
  [
    col({
      run_id: "r-arch",
      agent_name: "Architecture",
      duration_ms: 6200,
      cost_usd: 0.012,
      findings: [finding({ id: "f1", title: "Unbounded retry loop", run_id: "r-arch" })],
    }),
    col({ run_id: "r-perf", agent_name: "Performance", duration_ms: 8100, cost_usd: 0.02 }),
    col({ run_id: "r-sec", agent_name: "Security", status: "failed", error: "provider timeout", duration_ms: null, cost_usd: null }),
  ],
  { total_cost_usd: 0.031 },
);

let current: MultiAgentRun | { status: number };
let fetchMock: ReturnType<typeof vi.fn>;

function stubFetch() {
  fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/multi-agent-runs/mr1")) {
      if ("status" in current) {
        return { ok: false, status: current.status, statusText: "Not Found", json: async () => ({ error: { code: "not_found", message: "nope" } }) } as Response;
      }
      return { ok: true, status: 200, json: async () => current } as Response;
    }
    return { ok: true, status: 200, json: async () => ({ finding: {} }) } as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
}

function renderResults(view: "columns" | "tabs" = "columns", onViewChange = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ multiAgent, prReview }}>
        <MultiRunResults repoId="repo1" runId="mr1" view={view} onViewChange={onViewChange} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...ui, onViewChange };
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  current = DONE_RUN;
  stubFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("MultiRunResults: header and columns", () => {
  it("AC-28/AC-29/AC-31: loads the run, shows the meta line and one column per agent in server order", async () => {
    renderResults();
    // Expected: meta "N agents · parallel · Xs · $Y" from the response totals.
    expect(await screen.findByText("3 agents · parallel · 8.1s · $0.031")).toBeInTheDocument();
    const names = screen.getAllByTestId("column-name").map((n) => n.textContent);
    // Expected: columns keep the response order (the server sorts by agent name).
    expect(names).toEqual(["Architecture", "Performance", "Security"]);
    // Expected: status and cost in the header; a "View trace" action per column.
    const arch = screen.getAllByTestId("column")[0]!;
    expect(within(arch).getByText("done")).toBeInTheDocument();
    expect(within(arch).getByText("$0.012")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "View trace" })).toHaveLength(3);
    // Expected: the PR number is shown.
    expect(screen.getByText(/#482/)).toBeInTheDocument();
  });

  it("AC-29: while an agent runs the duration is — and the cost is the known part", async () => {
    current = run([col({ run_id: "r1", agent_name: "A" }), col({ run_id: "r2", agent_name: "B", status: "running", duration_ms: null, cost_usd: null })], {
      total_duration_ms: null,
      total_cost_usd: 0.01,
    });
    renderResults();
    // Expected: X is "—" while any column runs.
    expect(await screen.findByText("2 agents · parallel · — · $0.010")).toBeInTheDocument();
  });

  it("AC-25: shows findings in a column, and the failure reason for a failed one", async () => {
    renderResults();
    // Expected: compact finding row with title and file:lines.
    expect(await screen.findByText("Unbounded retry loop")).toBeInTheDocument();
    expect(screen.getByText("src/a.ts:10-14")).toBeInTheDocument();
    // Expected: the failed column shows its reason.
    expect(screen.getByText("reason: provider timeout")).toBeInTheDocument();
  });

  it("AC-26: a column whose agent was deleted reads Deleted agent", async () => {
    current = run([col({ run_id: "r1", agent_id: null, agent_name: null }), col({ run_id: "r2", agent_name: "B" })]);
    renderResults();
    // Expected: the placeholder label instead of an empty name.
    expect(await screen.findByText("Deleted agent")).toBeInTheDocument();
  });

  it("AC-20: when every run failed with the same reason each column shows it", async () => {
    current = run(
      [1, 2].map((i) => col({ run_id: `r${i}`, agent_name: `A${i}`, status: "failed", error: "Could not load the diff", duration_ms: null, cost_usd: null })),
      { total_duration_ms: 0, total_cost_usd: null },
    );
    renderResults();
    // Expected: both columns are failed with the same reason.
    expect(await screen.findAllByText("reason: Could not load the diff")).toHaveLength(2);
    expect(screen.getAllByText("failed")).toHaveLength(2);
  });

  it("AC-37: long titles, agent names and reasons carry the full text in a title attribute", async () => {
    current = run([
      col({
        run_id: "r1",
        agent_name: "N".repeat(80),
        status: "failed",
        error: LONG,
        findings: [finding({ id: "f1", title: "T".repeat(150), run_id: "r1" })],
      }),
    ]);
    renderResults();
    // Expected: the full text is reachable as a tooltip on each truncated element.
    expect(await screen.findByTitle("N".repeat(80))).toBeInTheDocument();
    expect(screen.getByTitle("T".repeat(150))).toBeInTheDocument();
    expect(screen.getByTitle(LONG)).toBeInTheDocument();
  });

  it("AC-45: LLM text with HTML is rendered as text, never as markup", async () => {
    const evil = `<img src=x onerror="alert(1)"> done`;
    current = run([
      col({
        run_id: "r1",
        agent_name: "<b>bold</b>",
        status: "failed",
        error: "<script>alert(1)</script>",
        findings: [finding({ id: "f1", title: evil, run_id: "r1" })],
      }),
    ]);
    const { container } = renderResults();
    // Expected: the raw strings appear as text …
    expect(await screen.findByText(evil)).toBeInTheDocument();
    expect(screen.getByText("<b>bold</b>")).toBeInTheDocument();
    // … and no element was created from them.
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
  });
});

describe("MultiRunResults: view switch and tabs", () => {
  it("AC-30: the switch reports the chosen view; tabs view shows a tab per agent", async () => {
    const { onViewChange } = renderResults("columns");
    await screen.findByText("Unbounded retry loop");
    fireEvent.click(screen.getByRole("button", { name: "Tabs" }));
    // Expected: the parent (URL owner) is told about "tabs".
    expect(onViewChange).toHaveBeenCalledWith("tabs");
    expect(screen.getByRole("button", { name: "Columns" })).toHaveAttribute("aria-pressed", "true");
    cleanup();
    renderResults("tabs");
    // Expected: tab buttons for each agent (same order) instead of columns.
    await screen.findByRole("button", { name: /Architecture/ });
    expect(screen.queryAllByTestId("column")).toHaveLength(0);
    expect(screen.getByRole("button", { name: /Performance/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Security/ })).toBeInTheDocument();
  });

  it("AC-32: the selected tab lists finding cards with Accept/Dismiss/eval case, confidence and fix, and no Learn", async () => {
    renderResults("tabs");
    // Expected: first tab selected by default; its finding is expanded.
    expect(await screen.findByText("Unbounded retry loop")).toBeInTheDocument();
    expect(screen.getByText("Cap the retries.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Turn into eval case/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Learn/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View trace" })).toBeInTheDocument();
    // Expected: another tab shows its own (empty) detail.
    fireEvent.click(screen.getByRole("button", { name: /Performance/ }));
    expect(screen.queryByText("Unbounded retry loop")).not.toBeInTheDocument();
  });

  it("AC-33: Accept posts to the finding action route", async () => {
    renderResults("tabs");
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith("/findings/f1/accept"));
      // Expected: the existing action route is used.
      expect((call?.[1] as RequestInit | undefined)?.method).toBe("POST");
    });
  });

  it("AC-33: Dismiss posts to the finding action route and the multi-run is read again", async () => {
    renderResults("tabs");
    await screen.findByText("Unbounded retry loop");
    const runReads = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/multi-agent-runs/mr1")).length;
    const before = runReads();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith("/findings/f1/dismiss"));
      // Expected: the existing dismiss route is used.
      expect((call?.[1] as RequestInit | undefined)?.method).toBe("POST");
    });
    // Expected: invalidating ['multi-run'] refetches the run.
    await waitFor(() => expect(runReads()).toBeGreaterThan(before));
  });

  it("AC-32: Turn into eval case opens the eval modal for a decided finding", async () => {
    current = run([
      col({ run_id: "r1", agent_name: "A", findings: [finding({ id: "f9", title: "Accepted one", run_id: "r1", accepted_at: "2026-12-19T11:00:00Z" })] }),
    ]);
    renderResults("tabs");
    fireEvent.click(await screen.findByRole("button", { name: /Turn into eval case/ }));
    // Expected: the modal gets the finding id.
    expect(screen.getByTestId("eval-modal")).toHaveTextContent("f9");
  });

  it("AC-37: the selected tab's header carries the full agent name as a title", async () => {
    current = run([col({ run_id: "r1", agent_name: "N".repeat(80) })]);
    renderResults("tabs");
    // Expected: tab labels are shortened, the full name is in the detail header tooltip.
    expect(await screen.findByTitle("N".repeat(80))).toBeInTheDocument();
  });
});

describe("MultiRunResults: trace drawer, live end, errors", () => {
  it("AC-34: View trace opens the drawer for that run without error toasts from the stream", async () => {
    renderResults();
    const buttons = await screen.findAllByRole("button", { name: "View trace" });
    fireEvent.click(buttons[0]!);
    const drawer = screen.getByTestId("drawer");
    // Expected: the run id, agent name and findings of that column; the drawer must not toast errors.
    expect(drawer).toHaveAttribute("data-run", "r-arch");
    expect(drawer).toHaveAttribute("data-agent", "Architecture");
    expect(drawer).toHaveAttribute("data-toast", "false");
    expect(drawer).toHaveAttribute("data-running", "false");
    expect(drawer).toHaveTextContent("Unbounded retry loop");
  });

  it("AC-35: a running column shows running, and when its stream ends the run is refetched with the final state", async () => {
    current = run([col({ run_id: "r1", agent_name: "A" }), col({ run_id: "r2", agent_name: "B", status: "running", duration_ms: null, cost_usd: null })], {
      total_duration_ms: null,
    });
    renderResults();
    expect(await screen.findByText("running")).toBeInTheDocument();
    // Expected: exactly the running run's SSE stream is open.
    await waitFor(() => expect(FakeEventSource.instances.map((i) => i.url)).toEqual([expect.stringMatching(/\/runs\/r2\/events$/)]));
    current = run([col({ run_id: "r1", agent_name: "A" }), col({ run_id: "r2", agent_name: "B", duration_ms: 3000, cost_usd: 1.5 })]);
    act(() => {
      FakeEventSource.instances[0]!.onerror?.();
    });
    // Expected: the final status and cost replace the running state after the refetch.
    expect(await screen.findByText("$1.50")).toBeInTheDocument();
    expect(screen.queryByText("running")).not.toBeInTheDocument();
  });

  it("AC-36: one toast when the last running agent ends and one failed", async () => {
    const toast = vi.spyOn(notify, "error").mockImplementation(() => {});
    current = run([col({ run_id: "r1", agent_name: "A" }), col({ run_id: "r2", agent_name: "B", status: "running", duration_ms: null, cost_usd: null })], {
      total_duration_ms: null,
    });
    renderResults();
    await screen.findByText("running");
    current = run([col({ run_id: "r1", agent_name: "A" }), col({ run_id: "r2", agent_name: "B", status: "failed", error: "boom", duration_ms: null, cost_usd: null })]);
    act(() => {
      FakeEventSource.instances[0]!.onerror?.();
    });
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    // Expected: names the failed agent and its reason.
    expect(toast).toHaveBeenCalledWith("B failed: boom");
    await screen.findByText("reason: boom");
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("AC-36: no toast when everything succeeded, or when an already-failed run is simply opened", async () => {
    const toast = vi.spyOn(notify, "error").mockImplementation(() => {});
    renderResults(); // DONE_RUN already holds a failed column
    await screen.findByText("reason: provider timeout");
    // Expected: opening a finished run (reload / deep link) does not toast.
    expect(toast).not.toHaveBeenCalled();
  });

  it("AC-38: a 404 shows an error state with a link back to Configure run", async () => {
    current = { status: 404 };
    renderResults();
    // Expected: error state and a link to the Configure run screen.
    expect(await screen.findByText("Could not load this run")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configure run" })).toHaveAttribute("href", "/repos/repo1/multi-agent");
  });

  it("AC-39: mounts the disagreement block for 2+ agents and hides it for one", async () => {
    renderResults();
    expect(await screen.findByText("Where agents disagree")).toBeInTheDocument();
    cleanup();
    current = run([col({ run_id: "r1", agent_name: "Solo" })]);
    renderResults();
    await screen.findByText("Solo");
    // Expected: a single-agent run has no disagreement block.
    expect(screen.queryByText("Where agents disagree")).not.toBeInTheDocument();
  });
});
