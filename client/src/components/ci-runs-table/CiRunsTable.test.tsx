import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import ciMessages from "../../../messages/en/ci.json";
import { CiRunsTable } from "./CiRunsTable";

afterEach(cleanup);

function run(over: Partial<CiRun> = {}): CiRun {
  return {
    id: "r1",
    ci_installation_id: "i1",
    pr_number: 42,
    ran_at: "2026-12-02T10:00:00Z",
    status: "done",
    findings_count: 3,
    cost_usd: 0.0123,
    github_url: "https://github.com/acme/api/actions/runs/9",
    source: "ci",
    agent: "Security Reviewer",
    duration_s: 125,
    repo: "acme/api",
    verdict: "request_changes",
    agent_id: "ag1",
    ...over,
  };
}

function renderTable(runs: CiRun[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ ci: ciMessages }}>
      <CiRunsTable runs={runs} />
    </NextIntlClientProvider>,
  );
}

describe("CiRunsTable (AC-24)", () => {
  it("renders the columns and one row's values from props", () => {
    renderTable([run()]);
    for (const name of ["Timestamp", "Pull request", "Repository", "Agent", "Verdict", "Findings", "Cost", "Duration"]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
    const row = screen.getAllByRole("row")[1]!;
    expect(within(row).getByText("#42")).toBeInTheDocument();
    expect(within(row).getByText("acme/api")).toBeInTheDocument();
    expect(within(row).getByText("Security Reviewer")).toBeInTheDocument();
    expect(within(row).getByText("Request changes")).toBeInTheDocument();
    expect(within(row).getByText("3")).toBeInTheDocument();
    expect(within(row).getByText("$0.012")).toBeInTheDocument();
    expect(within(row).getByText("2m 5s")).toBeInTheDocument();
  });

  it("shows an em dash for a null cost", () => {
    renderTable([run({ cost_usd: null })]);
    expect(within(screen.getAllByRole("row")[1]!).getByText("—", { selector: "[data-col='cost']" })).toBeInTheDocument();
  });

  it("shows 'deleted agent' when the agent id is null", () => {
    renderTable([run({ agent_id: null, agent: null })]);
    expect(screen.getByText("deleted agent")).toBeInTheDocument();
  });

  it("links a github run url with a safe target and does not link any other url", () => {
    renderTable([run(), run({ id: "r2", github_url: "https://evil.example/x" })]);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://github.com/acme/api/actions/runs/9");
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer");
  });
});
