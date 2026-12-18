import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, EvalSuiteRun } from "@devdigest/shared";
import evalMessages from "../../../../messages/en/eval.json";
import commonMessages from "../../../../messages/en/common.json";
import { notify } from "@/lib/toast";

const h = vi.hoisted(() => ({
  versions: vi.fn(),
  promote: vi.fn(),
}));

vi.mock("@/lib/hooks/eval", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/eval")>()),
  // Each run's own frozen snapshot (the prompt is what the compare shows).
  useEvalRun: (id: string) => ({
    data: { system_prompt: `prompt of ${id}`, case_results: [] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/hooks/agents", () => ({
  useAgentVersions: h.versions,
  usePromoteAgentVersion: () => ({ mutate: h.promote, isPending: false }),
}));

import { CompareView } from "./CompareView";

const AGENT = { id: "ag1", name: "Security Reviewer", version: 5 } as Agent;
const NOW = new Date("2026-12-10T12:00:00Z");

function run(id: string, agentVersion: number, ranAt: string): EvalSuiteRun {
  return {
    id,
    owner_kind: "agent",
    owner_id: "ag1",
    scope: "full",
    status: "done",
    progress: { done: 4, total: 4 },
    dataset_version: 3,
    agent_version: agentVersion,
    skill_versions: [],
    provider: "mock",
    model: "m",
    strategy: "single_pass",
    recall: 0.8,
    precision: 0.7,
    citation_accuracy: 0.9,
    invalid_citations: 0,
    passed: 3,
    scored: 4,
    cost_usd: 0.01,
    duration_ms: 1000,
    ran_at: ranAt,
    error: null,
    host_agent_id: null,
  };
}

const tree = (a: EvalSuiteRun, b: EvalSuiteRun, withPromote = true) => (
  <NextIntlClientProvider locale="en" now={NOW} timeZone="UTC" messages={{ eval: evalMessages, common: commonMessages }}>
    <CompareView a={a} b={b} onClose={vi.fn()} {...(withPromote ? { promote: { agent: AGENT } } : {})} />
  </NextIntlClientProvider>
);

const V3 = run("run-v3", 3, "2026-12-01T10:00:00Z");
const V5 = run("run-v5", 5, "2026-12-08T10:00:00Z");

beforeEach(() => {
  h.versions.mockReset();
  h.promote.mockReset();
  h.versions.mockReturnValue({ data: [{ agent_id: "ag1", version: 5, created_at: "x" }, { agent_id: "ag1", version: 3, created_at: "x" }] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CompareView Promote (AC-49, AC-50, AC-65)", () => {
  it("AC-49: Promote vN asks first, saying name, description and skill links stay; cancel sends nothing", async () => {
    render(tree(V3, V5));
    fireEvent.click(screen.getByRole("button", { name: "Promote v3" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Promote v3?");
    expect(dialog).toHaveTextContent("Security Reviewer");
    expect(dialog).toHaveTextContent("The agent's name, description and skill links stay unchanged.");
    // Promote is non-destructive: the confirm button must not use the danger (critical-red) style.
    expect(within(dialog).getByRole("button", { name: "Promote" }).style.color).not.toBe("var(--crit)");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.promote).not.toHaveBeenCalled();
  });

  it("AC-49: confirming sends exactly one promote request for that version and toasts the new version", async () => {
    const success = vi.spyOn(notify, "success").mockImplementation(() => {});
    h.promote.mockImplementation((_vars, opts) => opts.onSuccess({ version: 6 }));
    render(tree(V3, V5));
    fireEvent.click(screen.getByRole("button", { name: "Promote v3" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Promote" }));
    await vi.waitFor(() => expect(h.promote).toHaveBeenCalledTimes(1));
    expect(h.promote.mock.calls[0]![0]).toEqual({ agentId: "ag1", version: 3 });
    expect(success).toHaveBeenCalledWith("Promoted v3. The agent is now on v6.");
  });

  it("AC-50: the run on the agent's current version cannot be promoted, and the reason is shown", () => {
    render(tree(V3, V5));
    expect(screen.getByRole("button", { name: "Promote v5" })).toBeDisabled();
    expect(screen.getByText("v5 is already the current version")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Promote v3" })).toBeEnabled();
  });

  it("AC-65: a run whose version has no stored snapshot still compares from its own snapshot, but cannot be promoted", () => {
    const legacy = run("run-v1", 1, "2026-11-20T10:00:00Z");
    render(tree(legacy, V5));
    expect(screen.getByRole("button", { name: "Promote v1" })).toBeDisabled();
    expect(screen.getByText("Version snapshot not found")).toBeInTheDocument();
    // The legacy run's own frozen prompt is shown in the diff.
    expect(screen.getByTestId("prompt-diff")).toHaveTextContent("prompt of run-v1");
  });

  it("shows no Promote buttons when the compare is not agent-owned", () => {
    render(tree(V3, V5, false));
    expect(screen.queryByRole("button", { name: /^Promote/ })).toBeNull();
  });
});
