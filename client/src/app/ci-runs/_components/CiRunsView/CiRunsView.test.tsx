import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import ciMessages from "../../../../../messages/en/ci.json";

const h = vi.hoisted(() => ({
  runs: vi.fn(),
  refresh: vi.fn(),
  refreshState: { current: { isPending: false, data: undefined as unknown } },
}));

vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/lib/hooks/ci", () => ({
  useCiRuns: h.runs,
  useRefreshCiRuns: () => ({ mutate: h.refresh, ...h.refreshState.current }),
}));

import { CiRunsView } from "./CiRunsView";

afterEach(cleanup);
beforeEach(() => {
  h.runs.mockReset();
  h.refresh.mockReset();
  h.refreshState.current = { isPending: false, data: undefined };
});

function run(): CiRun {
  return {
    id: "r1", ci_installation_id: "i1", pr_number: 42, ran_at: "2026-12-02T10:00:00Z", status: "done",
    findings_count: 3, cost_usd: 0.5, github_url: "https://github.com/acme/api/actions/runs/9", source: "ci",
    agent: "Sec", duration_s: 5, repo: "acme/api", verdict: "comment", agent_id: "ag1",
  };
}

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ ci: ciMessages }}>
      <CiRunsView />
    </NextIntlClientProvider>,
  );
}

describe("CiRunsView", () => {
  it("triggers a refresh once on mount (AC-20)", () => {
    h.runs.mockReturnValue({ data: [run()], isLoading: false, isError: false });
    renderView();
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  it("the Refresh button refreshes again (AC-20)", () => {
    h.runs.mockReturnValue({ data: [run()], isLoading: false, isError: false });
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(h.refresh).toHaveBeenCalledTimes(2);
  });

  it("lists the repos that could not be read in an alert banner (AC-22)", () => {
    h.runs.mockReturnValue({ data: [run()], isLoading: false, isError: false });
    h.refreshState.current = { isPending: false, data: { new_runs: 0, failed_repos: ["acme/x", "acme/y"] } };
    renderView();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not read: acme/x, acme/y");
  });

  it("shows no banner when every repo was read", () => {
    h.runs.mockReturnValue({ data: [run()], isLoading: false, isError: false });
    h.refreshState.current = { isPending: false, data: { new_runs: 1, failed_repos: [] } };
    renderView();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the empty state when there are no runs (AC-25)", () => {
    h.runs.mockReturnValue({ data: [], isLoading: false, isError: false });
    renderView();
    expect(screen.getByText("No CI runs yet")).toBeInTheDocument();
    expect(screen.getByText(ciMessages.runs.emptyBody)).toBeInTheDocument();
  });

  it("while refreshing the button is disabled and rows stay visible (AC-26)", () => {
    h.runs.mockReturnValue({ data: [run()], isLoading: false, isError: false });
    h.refreshState.current = { isPending: true, data: undefined };
    renderView();
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();
    expect(screen.getByText("#42")).toBeInTheDocument();
  });
});
