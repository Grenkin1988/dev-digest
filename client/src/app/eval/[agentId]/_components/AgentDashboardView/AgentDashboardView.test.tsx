import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, EvalAgentDashboard, EvalSuiteRun } from "@devdigest/shared";
import evalMessages from "../../../../../../messages/en/eval.json";
import commonMessages from "../../../../../../messages/en/common.json";
import { ApiError } from "@/lib/api";

const h = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  query: { current: "" },
  dash: vi.fn(),
  runs: vi.fn(),
  agent: vi.fn(),
  agents: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push, replace: h.replace }),
  useSearchParams: () => new URLSearchParams(h.query.current),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/lib/hooks/agents", () => ({
  useAgent: h.agent,
  useAgents: h.agents,
  useAgentVersions: () => ({ data: [{ agent_id: "ag1", version: 3, created_at: "x" }] }),
  usePromoteAgentVersion: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/eval", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/eval")>()),
  useEvalDashboard: h.dash,
  useEvalRuns: h.runs,
  useEvalRun: () => ({ data: { system_prompt: "p", case_results: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
}));

import { AgentDashboardView } from "./AgentDashboardView";

const AG1 = "11111111-1111-4111-8111-111111111111";
const AG2 = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-12T12:00:00Z");

function run(id: string, over: Partial<EvalSuiteRun> = {}): EvalSuiteRun {
  return {
    id,
    owner_kind: "agent",
    owner_id: AG1,
    scope: "full",
    status: "done",
    progress: { done: 4, total: 4 },
    dataset_version: 3,
    agent_version: 5,
    skill_versions: [],
    provider: "mock",
    model: "m",
    strategy: "single_pass",
    recall: 0.82,
    precision: 0.71,
    citation_accuracy: 0.95,
    invalid_citations: 0,
    passed: 3,
    scored: 4,
    cost_usd: 0.01,
    duration_ms: 1000,
    ran_at: "2026-12-10T09:40:00Z",
    error: null,
    host_agent_id: null,
    ...over,
  };
}

function dashboard(over: Partial<EvalAgentDashboard> = {}): EvalAgentDashboard {
  const latest = run("run-new");
  const previous = run("run-old", { recall: 0.78, agent_version: 3, ran_at: "2026-12-05T09:40:00Z" });
  return {
    agent_id: AG1,
    days: 30,
    latest,
    previous,
    trend: [
      { run_id: "run-old", ran_at: previous.ran_at, agent_version: 3, dataset_version: 3, recall: 0.78, precision: 0.7, citation_accuracy: 0.9 },
      { run_id: "run-new", ran_at: latest.ran_at, agent_version: 5, dataset_version: 3, recall: 0.82, precision: 0.71, citation_accuracy: 0.95 },
    ],
    dataset_changes: [],
    alerts: [],
    ...over,
  };
}

function ready(d: EvalAgentDashboard, runs: EvalSuiteRun[] = [d.latest!, d.previous!].filter(Boolean)) {
  h.dash.mockReturnValue({ data: d, isLoading: false, isError: false, refetch: h.refetch });
  h.runs.mockReturnValue({ data: runs, isLoading: false, isError: false, refetch: vi.fn() });
}

const tree = () => (
  <NextIntlClientProvider locale="en" now={NOW} timeZone="UTC" messages={{ eval: evalMessages, common: commonMessages }}>
    <AgentDashboardView agentId={AG1} />
  </NextIntlClientProvider>
);

beforeEach(() => {
  for (const m of [h.push, h.replace, h.dash, h.runs, h.agent, h.agents, h.refetch]) m.mockReset();
  h.query.current = "";
  h.agent.mockReturnValue({ data: { id: AG1, name: "Security Reviewer", version: 5 } as Agent, isError: false, error: null, refetch: h.refetch });
  h.agents.mockReturnValue({
    data: [
      { id: AG1, name: "Security Reviewer" },
      { id: AG2, name: "Test Quality" },
    ],
  });
});
afterEach(cleanup);

describe("AgentDashboardView controls (AC-45, AC-66)", () => {
  it("AC-45: defaults to the 30-day range and asks the API for exactly that range", () => {
    ready(dashboard());
    render(tree());
    expect(screen.getByRole("radio", { name: "Last 30 days" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Last 7 days" })).not.toBeChecked();
    expect(h.dash).toHaveBeenCalledWith(AG1, 30);
  });

  it("AC-66: a range in the URL that is not 7, 30 or 90 falls back to 30 instead of reaching the API", () => {
    h.query.current = "days=9999";
    ready(dashboard());
    render(tree());
    expect(h.dash).toHaveBeenCalledWith(AG1, 30);
    expect(screen.getByRole("radio", { name: "Last 30 days" })).toBeChecked();
  });

  it("AC-45: reads the range from the URL and writes a new one back to it", () => {
    h.query.current = "days=90";
    ready(dashboard());
    render(tree());
    expect(screen.getByRole("radio", { name: "Last 90 days" })).toBeChecked();
    expect(h.dash).toHaveBeenCalledWith(AG1, 90);
    fireEvent.click(screen.getByRole("radio", { name: "Last 7 days" }));
    expect(h.replace).toHaveBeenCalledWith(`/eval/${AG1}?days=7`);
  });

  it("AC-45: the agent selector lists the agents and navigates to the chosen one, keeping the range", () => {
    h.query.current = "days=7";
    ready(dashboard());
    render(tree());
    const select = screen.getByRole("combobox", { name: "Agent" });
    expect(select).toHaveValue(AG1);
    fireEvent.change(select, { target: { value: AG2 } });
    expect(h.push).toHaveBeenCalledWith(`/eval/${AG2}?days=7`);
  });
});

describe("AgentDashboardView content (AC-45, AC-48)", () => {
  it("AC-45: shows the tiles of the latest counted run with deltas against the previous one, the trend and the runs", () => {
    ready(dashboard());
    render(tree());
    const recall = screen.getByTestId("tile-recall");
    expect(within(recall).getByText("82%")).toBeInTheDocument();
    expect(within(recall).getByText("▲ +4 pts")).toBeInTheDocument();
    // Two counted runs in range: the recall tile has its sparkline.
    expect(within(recall).getByRole("img", { name: /Recall/ })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Series" })).toBeInTheDocument();
    expect(screen.getAllByTestId("eval-run-row")).toHaveLength(2);
  });

  it("AC-48: shows an alert banner naming the metric, the drop in pp and the agent version", () => {
    ready(
      dashboard({
        alerts: [{ metric: "recall", drop_points: 4, agent_version: 5, previous_agent_version: 4, dataset_version: 3 }],
      }),
    );
    render(tree());
    expect(screen.getByRole("alert")).toHaveTextContent("Recall dropped 4 pp in agent v5 (vs agent v4 on dataset v3).");
  });

  it("AC-48: shows no alert banner when nothing dropped", () => {
    ready(dashboard());
    render(tree());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AC-47: a trend across two dataset versions shows the chart warning and the marker label", () => {
    const d = dashboard();
    d.trend[0]!.dataset_version = 2;
    d.dataset_changes = [{ index: 1, from: 2, to: 3 }];
    ready(d);
    render(tree());
    expect(screen.getByRole("alert")).toHaveTextContent("spans 2 dataset versions");
    expect(screen.getByText("dataset v2 → v3")).toBeInTheDocument();
  });

  it("AC-45: with no counted run it says so and still lists the runs (single-case ones are marked)", () => {
    const single = run("run-single", { scope: "single_case" });
    ready(dashboard({ latest: null, previous: null, trend: [] }), [single]);
    render(tree());
    expect(screen.getByText(/No counted run in this range or before it/)).toBeInTheDocument();
    expect(screen.getByText("No counted runs in this range.")).toBeInTheDocument();
    expect(screen.getByText("single case")).toBeInTheDocument();
  });

  it("AC-49: Compare of two runs offers Promote for the older version", () => {
    ready(dashboard());
    render(tree());
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(screen.getByRole("button", { name: "Promote v3" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Promote v5" })).toBeDisabled();
  });
});

describe("AgentDashboardView states (AC-45)", () => {
  it("shows a loading placeholder while the dashboard loads", () => {
    h.dash.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: h.refetch });
    h.runs.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    render(tree());
    expect(screen.getByLabelText("Loading the agent dashboard…")).toBeInTheDocument();
  });

  it("shows the error state with a retry for an agent that cannot be loaded (404)", () => {
    h.agent.mockReturnValue({ data: undefined, isError: true, error: new ApiError("Agent not found", 404), refetch: h.refetch });
    h.dash.mockReturnValue({ data: undefined, isLoading: false, isError: true, error: new ApiError("Agent not found", 404), refetch: h.refetch });
    h.runs.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() });
    render(tree());
    expect(screen.getByText("Could not load this agent's dashboard.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(h.refetch).toHaveBeenCalled();
  });
});
