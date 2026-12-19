/* ConfigureRun — AC-7 to AC-10, AC-13, AC-14. fetch is the only data fake. */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import multiAgent from "../../../../../../../messages/en/multiAgent.json";
import prReview from "../../../../../../../messages/en/prReview.json";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useParams: () => ({ repoId: "repo1" }),
}));

import { ConfigureRun } from "./ConfigureRun";

const AGENTS = [
  { id: "a-sec", name: "Security", model: "m", enabled: true },
  { id: "a-arch", name: "Architecture", model: "m", enabled: true },
  { id: "a-perf", name: "Performance", model: "m", enabled: true },
  { id: "a-off", name: "Disabled one", model: "m", enabled: false },
];
const PULLS = [
  { id: "pr-open", number: 482, title: "Add rate limiting", status: "open" },
  { id: "pr-merged", number: 480, title: "Old change", status: "merged" },
  { id: "pr-closed", number: 479, title: "Dropped", status: "closed" },
];
const ESTIMATES = [
  { agent_id: "a-arch", avg_duration_ms: 6200, avg_cost_usd: 0.012, sample_size: 5 },
  { agent_id: "a-perf", avg_duration_ms: null, avg_cost_usd: null, sample_size: 0 },
  { agent_id: "a-sec", avg_duration_ms: 8100, avg_cost_usd: 0.02, sample_size: 4 },
];

let fetchMock: ReturnType<typeof vi.fn>;
function stubFetch(opts: { estimatesFail?: boolean } = {}) {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const json = (body: unknown, ok = true) =>
      ({ ok, status: ok ? 200 : 500, statusText: "x", json: async () => body }) as Response;
    if (url.endsWith("/agents/estimates")) return opts.estimatesFail ? json({}, false) : json(ESTIMATES);
    if (url.endsWith("/agents")) return json(AGENTS);
    if (url.endsWith("/repos/repo1/pulls")) return json(PULLS);
    if (url.endsWith("/review") && init?.method === "POST")
      return json({ pr_id: "pr-open", runs: [{ run_id: "r1" }], reviews: [], multi_agent_run_id: "mr9" });
    return json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
}

function renderConfigure(initialPrNumber: number | null = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ multiAgent, prReview }}>
        <ConfigureRun repoId="repo1" initialPrNumber={initialPrNumber} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const runButton = () => screen.getByRole("button", { name: /Run multi-agent review/ });

beforeEach(() => {
  push.mockReset();
  stubFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ConfigureRun", () => {
  it("AC-7/AC-8: without a PR shows the empty state and a disabled run button; lists enabled agents sorted", async () => {
    renderConfigure();
    // Expected: asks to pick a PR first.
    expect(await screen.findByText("Pick a pull request first")).toBeInTheDocument();
    expect(runButton()).toBeDisabled();
    // Expected: enabled agents only, in name order.
    const boxes = await screen.findAllByRole("checkbox");
    expect(boxes.map((b) => b.closest("label")?.textContent)).toEqual(["Architecture", "Performance", "Security"]);
  });

  it("AC-7/AC-8: choosing a PR from the selector enables the count button once an agent is selected", async () => {
    renderConfigure();
    await screen.findAllByRole("checkbox");
    fireEvent.click(screen.getByRole("button", { name: /Select a pull request/ }));
    fireEvent.click(await screen.findByText(/Add rate limiting/));
    // Expected: PR chosen, no agent yet → still disabled, count 0.
    expect(screen.queryByText("Pick a pull request first")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run multi-agent review (0)" })).toBeDisabled();
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    // Expected: count follows the selection and the button is enabled.
    expect(screen.getByRole("button", { name: "Run multi-agent review (1)" })).toBeEnabled();
  });

  it("AC-7: the PR from the pr parameter is preselected", async () => {
    renderConfigure(482);
    // Expected: the selector shows the PR; no empty state.
    expect(await screen.findByRole("button", { name: /#482/ })).toBeInTheDocument();
    expect(screen.queryByText("Pick a pull request first")).not.toBeInTheDocument();
  });

  it("AC-9: warns for a merged or closed PR and still allows the launch", async () => {
    renderConfigure(480);
    // Expected: the merged warning.
    expect(await screen.findByText("PR is merged — you can still run it")).toBeInTheDocument();
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]!);
    expect(screen.getByRole("button", { name: "Run multi-agent review (1)" })).toBeEnabled();
    cleanup();
    renderConfigure(479);
    // Expected: the closed warning.
    expect(await screen.findByText("PR is closed — you can still run it")).toBeInTheDocument();
  });

  it("AC-10: shows each agent's estimate and — for an agent without history", async () => {
    renderConfigure(482);
    // Expected: known estimates formatted, the no-history agent shows "— · —", never 0.
    expect(await screen.findByText("6.2s · $0.012")).toBeInTheDocument();
    expect(screen.getByText("8.1s · $0.020")).toBeInTheDocument();
    expect(screen.getByText("— · —")).toBeInTheDocument();
    expect(screen.queryByText(/\$0\.000/)).not.toBeInTheDocument();
  });

  it("AC-11/AC-12: the total reads ≈ time · cost · parallel fan-out and marks unknown agents", async () => {
    renderConfigure(482);
    await screen.findByText("6.2s · $0.012");
    fireEvent.click(screen.getByRole("checkbox", { name: "Architecture" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Security" }));
    // Expected: max time 8.1s, summed cost $0.032, no unknown marker.
    expect(screen.getByText("≈ 8.1s · $0.032 · parallel fan-out")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Performance" }));
    // Expected: same known part plus the unknown marker.
    expect(screen.getByText(/≈ 8\.1s · \$0\.032 · parallel fan-out \+ unknown/)).toBeInTheDocument();
  });

  it("AC-14: when the estimate request fails every estimate is — and the run stays usable", async () => {
    stubFetch({ estimatesFail: true });
    renderConfigure(482);
    await waitFor(() => expect(screen.getAllByText("— · —")).toHaveLength(3));
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    // Expected: the run button still works.
    expect(screen.getByRole("button", { name: "Run multi-agent review (1)" })).toBeEnabled();
  });

  it("AC-13: a successful launch navigates to ?run=<multiRunId> with the chosen ids", async () => {
    renderConfigure(482);
    await screen.findByText("6.2s · $0.012");
    fireEvent.click(screen.getByRole("checkbox", { name: "Security" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Architecture" }));
    fireEvent.click(screen.getByRole("button", { name: "Run multi-agent review (2)" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("?run=mr9"));
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "POST");
    // Expected: posted to the chosen PR with the agents in name order.
    expect(String(post?.[0])).toMatch(/\/pulls\/pr-open\/review$/);
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({ agentIds: ["a-arch", "a-sec"] });
  });

  it("Select all and Clear drive the count", async () => {
    renderConfigure(482);
    await screen.findAllByRole("checkbox");
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    // Expected: all three enabled agents selected.
    expect(screen.getByRole("button", { name: "Run multi-agent review (3)" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(within(document.body).getByRole("button", { name: "Run multi-agent review (0)" })).toBeDisabled();
  });
});
