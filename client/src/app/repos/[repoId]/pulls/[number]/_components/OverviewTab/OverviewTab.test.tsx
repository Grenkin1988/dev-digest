import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import intent from "../../../../../../../../messages/en/intent.json";
import runCost from "../../../../../../../../messages/en/runCost.json";
import brief from "../../../../../../../../messages/en/brief.json";
import blast from "../../../../../../../../messages/en/blast.json";
import { OverviewTab } from "./OverviewTab";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// The Overview also hosts the PR Brief, Intent and Blast cards, which read through
// TanStack Query: give them a client. The brief route answers "no brief yet"; every other
// fetch never settles, so only the cost rows are asserted on.
function renderOverview(
  pr: Omit<Parameters<typeof OverviewTab>[0]["pr"], "id" | "number" | "head_sha">,
) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      String(url).endsWith("/pulls/pr-1/brief")
        ? Promise.resolve(
            new Response(
              JSON.stringify({ brief: null, current_head_sha: "abc1234", stale: false }),
              { status: 200, headers: { "content-type": "application/json" } },
            ),
          )
        : new Promise(() => {}),
    ),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="en" messages={{ runCost, intent, brief, blast }}>
        <OverviewTab
          pr={{ id: "pr-1", number: 482, head_sha: "abc1234", ...pr }}
          repoId="repo-1"
          repoFullName="acme/payments-api"
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("OverviewTab — review cost", () => {
  it("shows the PR total and the latest round separately", () => {
    renderOverview({
      body: null,
      cost_usd: 0.05,
      tokens_in: 9000,
      tokens_out: 1500,
      latest_round_cost_usd: 0.02,
      latest_round_tokens_in: 3000,
      latest_round_tokens_out: 500,
    });
    const total = screen.getByTestId("overview-cost");
    expect(total).toHaveTextContent("Total review cost");
    expect(within(total).getByTestId("run-cost")).toHaveTextContent("$0.05");
    expect(within(total).getByTestId("run-cost")).toHaveTextContent("9K→1.5K");

    const latest = screen.getByTestId("overview-cost-latest-round");
    expect(latest).toHaveTextContent("Latest round");
    expect(within(latest).getByTestId("run-cost")).toHaveTextContent("$0.02");
    expect(within(latest).getByTestId("run-cost")).toHaveTextContent("3K→500");
  });

  it("hosts both cost rows in the PR Brief area, above the Intent card", () => {
    renderOverview({ body: null, cost_usd: null, tokens_in: null, tokens_out: null });
    expect(screen.getByText("PR Brief")).toBeInTheDocument();
    const brief = screen.getByTestId("pr-brief");
    expect(within(brief).getByTestId("overview-cost")).toBeInTheDocument();
    expect(within(brief).getByTestId("overview-cost-latest-round")).toBeInTheDocument();
    expect(
      brief.compareDocumentPosition(screen.getByTestId("intent-card")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("renders dashes, never $0, before any run has usage data", () => {
    renderOverview({ body: null, cost_usd: null, tokens_in: null, tokens_out: null });
    for (const id of ["overview-cost", "overview-cost-latest-round"]) {
      expect(within(screen.getByTestId(id)).getByTestId("run-cost")).toHaveTextContent(/^—$/);
    }
  });
});
