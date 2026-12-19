/* AgentPicker — AC-1 to AC-5. fetch is the only fake (plus next/navigation and the toast bridge). */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../../../../../../messages/en/prReview.json";
import { notify } from "@/lib/toast";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useParams: () => ({ repoId: "repo1" }),
}));

import { AgentPicker } from "./AgentPicker";

const AGENTS = [
  { id: "a-sec", name: "Security", model: "gpt-4.1", enabled: true },
  { id: "a-arch", name: "architecture", model: "gpt-4.1", enabled: true },
  { id: "a-perf", name: "Performance", model: "gpt-4.1", enabled: false },
  { id: "a-bug", name: "Bugs", model: "gpt-4.1", enabled: true },
];

let fetchMock: ReturnType<typeof vi.fn>;

function stubFetch(launch: unknown = { pr_id: "pr1", runs: [{ run_id: "r1" }, { run_id: "r2" }], reviews: [], multi_agent_run_id: "mr1" }) {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const body = url.endsWith("/agents") ? AGENTS : url.includes("/review") && init?.method === "POST" ? launch : [];
    return { ok: true, status: 200, json: async () => body } as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
}

function renderPicker(props: Partial<React.ComponentProps<typeof AgentPicker>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        <AgentPicker prId="pr1" {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

async function openPicker() {
  fireEvent.click(screen.getByRole("button", { name: /Run Review/ }));
  return screen.findAllByRole("checkbox");
}

beforeEach(() => {
  push.mockReset();
  stubFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AgentPicker", () => {
  it("AC-1: lists only enabled agents, sorted by name, with Select all and Clear", async () => {
    renderPicker();
    const boxes = await openPicker();
    // Expected: the disabled agent is absent; the rest are in case-insensitive name order.
    expect(boxes.map((b) => b.closest("label")?.textContent)).toEqual(["architecture", "Bugs", "Security"]);
    expect(screen.queryByText("Performance")).not.toBeInTheDocument();
    expect(screen.getByText("Pick agents to run")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    // Expected: Select all checks every listed agent and the run button shows the count.
    expect(screen.getAllByRole("checkbox").map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "true", "true"]);
    expect(screen.getByRole("button", { name: "Run 3 agents" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    // Expected: Clear unchecks everything.
    expect(screen.getAllByRole("checkbox").map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "false", "false"]);
  });

  it("AC-2: the run button is disabled while nothing is selected", async () => {
    renderPicker();
    await openPicker();
    // Expected: disabled at 0, enabled at 1.
    expect(screen.getByRole("button", { name: "Run 0 agents" })).toBeDisabled();
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    expect(screen.getByRole("button", { name: "Run 1 agent" })).toBeEnabled();
  });

  it("AC-3: a single selected agent still launches with agentIds", async () => {
    renderPicker();
    await openPicker();
    fireEvent.click(screen.getAllByRole("checkbox")[1]!); // Bugs
    fireEvent.click(screen.getByRole("button", { name: "Run 1 agent" }));
    await waitFor(() => {
      const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "POST");
      // Expected: POST /pulls/pr1/review with {agentIds:[<Bugs>]}, not {agentId}.
      expect(post?.[0]).toMatch(/\/pulls\/pr1\/review$/);
      expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({ agentIds: ["a-bug"] });
    });
  });

  it("AC-3/AC-4: sends ids in sorted order, shows one toast with the multi-agent link, stays on the page", async () => {
    const toast = vi.spyOn(notify, "toast").mockImplementation(() => {});
    const onRunsStarted = vi.fn();
    const onRunStart = vi.fn();
    const onRunSettled = vi.fn();
    renderPicker({ onRunsStarted, onRunStart, onRunSettled });
    await openPicker();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    fireEvent.click(screen.getByRole("button", { name: "Run 3 agents" }));

    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "POST");
    // Expected: agent ids follow the picker's name order.
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({ agentIds: ["a-arch", "a-bug", "a-sec"] });
    // Expected: one toast, counted from the started runs, linking to the results page of the multi-run.
    expect(toast).toHaveBeenCalledWith("2 agents started", "info", {
      href: "/repos/repo1/multi-agent?run=mr1",
      label: "Open multi-agent view",
    });
    // Expected: the parent hears about the runs, and the user is not navigated away.
    expect(onRunStart).toHaveBeenCalledTimes(1);
    expect(onRunsStarted).toHaveBeenCalledWith(["r1", "r2"]);
    await waitFor(() => expect(onRunSettled).toHaveBeenCalledTimes(1));
    expect(push).not.toHaveBeenCalled();
  });

  it("AC-5: shows the merged warning for a merged or closed PR and still allows the launch", async () => {
    renderPicker({ warnMerged: true });
    await openPicker();
    // Expected: the same warning text the old dropdown showed.
    expect(screen.getByText("Already merged — review is informational")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    expect(screen.getByRole("button", { name: "Run 1 agent" })).toBeEnabled();
  });

  it("AC-5: shows no warning for an open PR", async () => {
    renderPicker({ warnMerged: false });
    await openPicker();
    // Expected: no warning row.
    expect(screen.queryByText("Already merged — review is informational")).not.toBeInTheDocument();
  });
});
