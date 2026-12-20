/* LatestMultiRunLink — PR Detail's way back to this PR's newest multi-agent run. fetch is the only data fake. */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../../../../../../messages/en/prReview.json";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useParams: () => ({ repoId: "repo1" }),
}));

import { LatestMultiRunLink } from "./LatestMultiRunLink";

let fetchMock: ReturnType<typeof vi.fn>;
function stubRuns(body: unknown, status = 200) {
  fetchMock = vi.fn(async () => ({ ok: status < 400, status, json: async () => body }) as Response);
  vi.stubGlobal("fetch", fetchMock);
}

function renderLink() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        <LatestMultiRunLink prId="pr1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => push.mockReset());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("LatestMultiRunLink", () => {
  it("opens the newest multi-run of the PR on its results page", async () => {
    stubRuns([
      { id: "mr2", ran_at: "2026-12-19T16:00:00.000Z", agent_count: 3 },
      { id: "mr1", ran_at: "2026-12-19T15:00:00.000Z", agent_count: 2 },
    ]);
    renderLink();

    const link = await screen.findByRole("button", { name: "Latest multi-agent run" });
    // Expected: it reads this PR's list from the new endpoint.
    expect(String(fetchMock.mock.calls[0]![0])).toContain("/pulls/pr1/multi-agent-runs");
    // Expected: the tooltip names the agent count of the newest run.
    expect(link).toHaveAttribute("title", "Open the latest multi-agent run (3 agents)");

    fireEvent.click(link);
    // Expected: navigation to the first (newest) entry, not an older one.
    expect(push).toHaveBeenCalledWith("/repos/repo1/multi-agent?run=mr2");
  });

  it("renders nothing for a PR without a multi-run", async () => {
    stubRuns([]);
    renderLink();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    // Expected: no link at all when there is nothing to open.
    expect(screen.queryByRole("button", { name: "Latest multi-agent run" })).not.toBeInTheDocument();
  });

  it("renders nothing when the list cannot be loaded", async () => {
    stubRuns({ error: "boom" }, 500);
    renderLink();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    // Expected: a failed read hides the link instead of breaking the header.
    expect(screen.queryByRole("button", { name: "Latest multi-agent run" })).not.toBeInTheDocument();
  });
});
