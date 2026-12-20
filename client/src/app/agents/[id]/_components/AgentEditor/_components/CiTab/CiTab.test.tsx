import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, CiInstallation, CiRun } from "@devdigest/shared";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import ciMessages from "../../../../../../../../messages/en/ci.json";

const h = vi.hoisted(() => ({
  installations: vi.fn(),
  runs: vi.fn(),
  updateMutate: vi.fn(),
}));

vi.mock("@/lib/hooks/ci", () => ({
  useCiInstallations: h.installations,
  useCiRuns: h.runs,
  useExportCiFiles: () => ({ mutate: vi.fn(), isPending: false }),
  useInstallCi: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/agents", () => ({
  useUpdateAgent: () => ({ mutate: h.updateMutate, isPending: false }),
}));

import { CiTab } from "./CiTab";

afterEach(cleanup);
beforeEach(() => {
  h.installations.mockReset();
  h.runs.mockReset();
  h.updateMutate.mockReset();
  h.runs.mockReturnValue({ data: [], isLoading: false });
});

const AGENT = { id: "ag1", name: "Sec", version: 4, ci_fail_on: "critical" } as Agent;

function install(over: Partial<CiInstallation> = {}): CiInstallation {
  return {
    id: "i1",
    agent_id: "ag1",
    repo: "acme/payments-api",
    target_type: "gha",
    installed_at: "2026-12-01T00:00:00Z",
    status: "pr_open",
    exported_version: 3,
    pr_url: "https://github.com/acme/payments-api/pull/7",
    ...over,
  };
}

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agents: agentsMessages, ci: ciMessages }}>
      <CiTab agent={AGENT} />
    </NextIntlClientProvider>,
  );
}

describe("CiTab (AC-1…AC-5)", () => {
  it("lists installations with repo, version, an Outdated badge and the PR link (AC-1, AC-3)", () => {
    h.installations.mockReturnValue({ data: [install()], isLoading: false });
    renderTab();
    expect(screen.getByText("acme/payments-api")).toBeInTheDocument();
    expect(screen.getByText("v3")).toBeInTheDocument();
    expect(screen.getByText("Outdated")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /PR/ });
    expect(link).toHaveAttribute("href", "https://github.com/acme/payments-api/pull/7");
  });

  it("shows no Outdated badge when the exported version is current (AC-3)", () => {
    h.installations.mockReturnValue({ data: [install({ exported_version: 4 })], isLoading: false });
    renderTab();
    expect(screen.queryByText("Outdated")).not.toBeInTheDocument();
  });

  it("does not render a non-github PR url as a link (security)", () => {
    h.installations.mockReturnValue({ data: [install({ pr_url: "javascript:alert(1)" })], isLoading: false });
    renderTab();
    expect(screen.queryByRole("link", { name: /PR/ })).not.toBeInTheDocument();
  });

  it("shows the empty state with an Add to CI action when there are no installations (AC-2)", () => {
    h.installations.mockReturnValue({ data: [], isLoading: false });
    renderTab();
    expect(screen.getByText("Not in CI yet")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Add to CI" }).length).toBeGreaterThan(0);
  });

  it("does not flash the empty state while installations are loading (AC-2)", () => {
    h.installations.mockReturnValue({ data: undefined, isLoading: true });
    renderTab();
    expect(screen.queryByText("Not in CI yet")).not.toBeInTheDocument();
  });

  it("offers the 4 fail-on options and saves a change as { ci_fail_on } (AC-4)", () => {
    h.installations.mockReturnValue({ data: [], isLoading: false });
    renderTab();
    const select = screen.getByRole("combobox", { name: "Fail CI on" });
    expect(within(select).getAllByRole("option")).toHaveLength(4);
    expect(select).toHaveValue("critical");
    fireEvent.change(select, { target: { value: "warning" } });
    expect(h.updateMutate).toHaveBeenCalledWith({ id: "ag1", patch: { ci_fail_on: "warning" } });
  });

  it("renders the agent's recent CI runs through the shared table (AC-1)", () => {
    h.installations.mockReturnValue({ data: [], isLoading: false });
    h.runs.mockReturnValue({
      data: [
        {
          id: "r1", ci_installation_id: null, pr_number: 12, ran_at: "2026-12-02T10:00:00Z", status: "done",
          findings_count: 2, cost_usd: 0.5, github_url: "https://github.com/acme/x/actions/runs/1", source: "ci",
          agent: "Sec", duration_s: 5, repo: "acme/x", verdict: "comment", agent_id: "ag1",
        } satisfies CiRun,
      ],
      isLoading: false,
    });
    renderTab();
    expect(h.runs).toHaveBeenCalledWith("ag1");
    expect(screen.getByText("#12")).toBeInTheDocument();
  });

  it("Add to CI opens the export wizard (AC-5)", () => {
    h.installations.mockReturnValue({ data: [], isLoading: false });
    renderTab();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Add to CI" })[0]!);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
