import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalOverview, EvalOverviewCard, EvalOverviewRun, EvalRunAllResponse } from "@devdigest/shared";
import evalMessages from "../../../../../messages/en/eval.json";

const h = vi.hoisted(() => ({
  overview: vi.fn(),
  runAllMutate: vi.fn(),
  runAllData: { current: undefined as unknown },
  refetch: vi.fn(),
}));

vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/lib/hooks/eval", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/eval")>()),
  useEvalOverview: h.overview,
  useRunAllAgents: () => ({ mutate: h.runAllMutate, isPending: false, data: h.runAllData.current }),
}));

import { EvalOverviewView } from "./EvalOverviewView";

const NOW = new Date("2026-12-10T12:00:00Z");
const A1 = "11111111-1111-4111-8111-111111111111";
const A2 = "22222222-2222-4222-8222-222222222222";

function card(over: Partial<EvalOverviewCard> = {}): EvalOverviewCard {
  return {
    agent_id: A1,
    agent_name: "Security Reviewer",
    provider: "openai",
    model: "gpt-4o",
    last_counted_at: "2026-12-10T10:00:00Z",
    last_agent_version: 7,
    last_passed: 17,
    last_scored: 20,
    recall: 0.82,
    precision: 0.71,
    citation_accuracy: 0.95,
    sparkline: [
      { ran_at: "2026-12-08T10:00:00Z", recall: 0.7, precision: 0.6, citation_accuracy: 0.9 },
      { ran_at: "2026-12-10T10:00:00Z", recall: 0.82, precision: 0.71, citation_accuracy: 0.95 },
    ],
    ...over,
  };
}

function overviewRun(over: Partial<EvalOverviewRun> = {}): EvalOverviewRun {
  return {
    id: "run-1",
    owner_kind: "agent",
    owner_id: A1,
    agent_name: "Security Reviewer",
    scope: "full",
    status: "done",
    progress: { done: 4, total: 4 },
    dataset_version: 1,
    agent_version: 1,
    skill_versions: [],
    provider: "openai",
    model: "gpt-4o",
    strategy: "single_pass",
    recall: 0.82,
    precision: 0.71,
    citation_accuracy: 0.95,
    invalid_citations: 0,
    passed: 3,
    scored: 4,
    cost_usd: null,
    duration_ms: 10,
    ran_at: "2026-12-10T09:40:00Z",
    error: null,
    host_agent_id: null,
    ...over,
  };
}

function ok(data: EvalOverview) {
  h.overview.mockReturnValue({ data, isLoading: false, isError: false, refetch: h.refetch });
}

const tree = () => (
  <NextIntlClientProvider locale="en" now={NOW} timeZone="UTC" messages={{ eval: evalMessages }}>
    <EvalOverviewView />
  </NextIntlClientProvider>
);

beforeEach(() => {
  h.overview.mockReset();
  h.runAllMutate.mockReset();
  h.refetch.mockReset();
  h.runAllData.current = undefined;
});
afterEach(cleanup);

describe("EvalOverviewView cards and table (AC-43, AC-70)", () => {
  it("AC-43: shows a row per agent with model chip, last run version, time and pass count, metrics and a link to its dashboard", () => {
    ok({ cards: [card()], recent_runs: [] });
    render(tree());
    const link = screen.getByRole("link", { name: /Security Reviewer/ });
    expect(link).toHaveAttribute("href", `/eval/${A1}`);
    expect(within(link).getByText("gpt-4o")).toBeInTheDocument();
    // The subtitle names the latest counted run: its agent version, time (UTC in this test) and pass count.
    expect(within(link).getByText("Last run v7 · 2026-12-10 10:00 · 17/20 pass")).toBeInTheDocument();
    expect(within(link).getByText("82%")).toBeInTheDocument();
    expect(within(link).getByText("71%")).toBeInTheDocument();
    expect(within(link).getByText("95%")).toBeInTheDocument();
    // Two counted runs: one recall sparkline, as in the design.
    expect(within(link).getAllByRole("img")).toHaveLength(1);
  });

  it("AC-70: an agent with cases but no counted run shows n/a three times and never run, with no sparkline", () => {
    ok({
      cards: [card({ agent_id: A2, agent_name: "Test Quality", last_counted_at: null, last_agent_version: null, last_passed: null, last_scored: null, recall: null, precision: null, citation_accuracy: null, sparkline: [] })],
      recent_runs: [],
    });
    render(tree());
    const link = screen.getByRole("link", { name: /Test Quality/ });
    expect(within(link).getAllByText("n/a")).toHaveLength(3);
    expect(within(link).getByText("never run")).toBeInTheDocument();
    expect(within(link).queryByRole("img")).toBeNull();
  });

  it("AC-43: a single counted run has no sparkline to draw", () => {
    ok({ cards: [card({ sparkline: [card().sparkline[0]!] })], recent_runs: [] });
    render(tree());
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("AC-43: the recent runs table tags single-case and unfinished runs and shows agent, time, version, metrics and pass count", () => {
    ok({
      cards: [card()],
      recent_runs: [
        overviewRun({ id: "r2", scope: "single_case", recall: 1, precision: 1, citation_accuracy: 1, ran_at: "2026-12-10T10:02:00Z" }),
        overviewRun({ id: "r1", agent_version: 6 }),
        overviewRun({ id: "r0", status: "partial", ran_at: "2026-12-09T08:05:00Z" }),
      ],
    });
    render(tree());
    const rows = screen.getAllByTestId("eval-overview-run");
    // Newest first: the single-case run is tagged and shows its time as a mono stamp.
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText("single case")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Security Reviewer")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("2026-12-10 10:02")).toBeInTheDocument();
    expect(within(rows[0]!).getAllByText("100%")).toHaveLength(3);
    // A finished full run carries no tag; its version and passed/scored count are shown.
    expect(within(rows[1]!).queryByText("single case")).toBeNull();
    expect(within(rows[1]!).queryByText("done")).toBeNull();
    expect(within(rows[1]!).getByText("v6")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("3/4")).toBeInTheDocument();
    // A run that did not finish cleanly shows its status as a tag.
    expect(within(rows[2]!).getByText("partial")).toBeInTheDocument();
  });

  it("shows an agent name as text, never as markup", () => {
    ok({ cards: [card({ agent_name: "<b>bold</b> agent" })], recent_runs: [] });
    render(tree());
    expect(screen.getByText("<b>bold</b> agent")).toBeInTheDocument();
  });

  it("shows a loading state, an empty state and an error state with a retry", () => {
    h.overview.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: h.refetch });
    const first = render(tree());
    expect(screen.getByLabelText("Loading the eval overview…")).toBeInTheDocument();
    first.unmount();
    ok({ cards: [], recent_runs: [] });
    const second = render(tree());
    expect(screen.getByText(/No agent has eval cases yet/)).toBeInTheDocument();
    second.unmount();
    h.overview.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: h.refetch });
    render(tree());
    expect(screen.getByText("Could not load the eval overview.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(h.refetch).toHaveBeenCalled();
  });
});

describe("EvalOverviewView Run all agents (AC-44)", () => {
  it("starts the run for every eligible agent when the button is clicked", () => {
    ok({ cards: [card()], recent_runs: [] });
    render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Run all agents" }));
    expect(h.runAllMutate).toHaveBeenCalledTimes(1);
  });

  it("reports how many runs started and each skipped agent with its reason in a status region", () => {
    ok({ cards: [card()], recent_runs: [] });
    const result: EvalRunAllResponse = {
      started: [
        { agent_id: A1, run_id: "r1" },
        { agent_id: A2, run_id: "r2" },
      ],
      skipped: [
        { agent_id: "33333333-3333-4333-8333-333333333333", agent_name: "Perf", reason: "no_cases" },
        { agent_id: "44444444-4444-4444-8444-444444444444", agent_name: "Legacy", reason: "disabled" },
        { agent_id: "55555555-5555-4555-8555-555555555555", agent_name: "Big", reason: "too_many_cases" },
        { agent_id: "66666666-6666-4666-8666-666666666666", agent_name: "Busy", reason: "active_run" },
      ],
    };
    h.runAllData.current = result;
    render(tree());
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Started 2 runs.");
    expect(status).toHaveTextContent("Perf (no cases)");
    expect(status).toHaveTextContent("Legacy (disabled)");
    expect(status).toHaveTextContent("Big (too many cases)");
    expect(status).toHaveTextContent("Busy (a run is already active)");
  });
});
