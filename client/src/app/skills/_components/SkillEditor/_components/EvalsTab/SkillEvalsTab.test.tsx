import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, EvalCaseListItem, EvalSuiteRun, Skill } from "@devdigest/shared";
import evalMessages from "../../../../../../../messages/en/eval.json";
import commonMessages from "../../../../../../../messages/en/common.json";

const h = vi.hoisted(() => ({
  agents: vi.fn(),
  links: vi.fn(),
  runs: vi.fn(),
  cases: vi.fn(),
  startMutate: vi.fn(),
}));

vi.mock("@/lib/hooks/agents", () => ({
  useAgents: h.agents,
  useAgentVersions: () => ({ data: [] }),
  usePromoteAgentVersion: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/skills", () => ({ useAgentsSkillLinks: h.links }));
vi.mock("@/lib/hooks/eval", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks/eval")>()),
  useEvalRuns: h.runs,
  useEvalCases: h.cases,
  useEvalRun: () => ({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() }),
  useStartEvalRun: () => ({ mutate: h.startMutate, mutateAsync: vi.fn(), isPending: false }),
  useDeleteEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
  useCreateEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { EvalsTab } from "./EvalsTab";

const NOW = new Date("2026-12-10T12:00:00Z");
const SKILL_OWNER = { kind: "skill", id: "sk1" };
const agent = (id: string, name: string, enabled: boolean) => ({ id, name, enabled }) as Agent;

function skill(enabled: boolean): Skill {
  return { id: "sk1", name: "unit-testing", enabled, version: 4 } as Skill;
}

function aCase(): EvalCaseListItem {
  return {
    id: "c1",
    owner_kind: "skill",
    owner_id: "sk1",
    name: "skill case",
    input_diff: "diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1,1 +1,2 @@\n a\n+b\n",
    input_meta: {},
    expected_output: [],
    notes: null,
    source_finding_id: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_result: null,
  };
}

function setup(opts: { agents: Agent[]; links: Record<string, { skill_id: string }[]>; runs?: EvalSuiteRun[] }) {
  h.agents.mockReturnValue({ data: opts.agents, isLoading: false, isError: false, refetch: vi.fn() });
  h.links.mockReturnValue(opts.links);
  h.runs.mockReturnValue({ data: opts.runs ?? [], isLoading: false, isError: false, refetch: vi.fn() });
  h.cases.mockReturnValue({ data: [aCase()], isLoading: false, isError: false, refetch: vi.fn() });
}

const tree = (s: Skill) => (
  <NextIntlClientProvider locale="en" now={NOW} timeZone="UTC" messages={{ eval: evalMessages, common: commonMessages }}>
    <EvalsTab skill={s} />
  </NextIntlClientProvider>
);

beforeEach(() => {
  for (const m of [h.agents, h.links, h.runs, h.cases, h.startMutate]) m.mockReset();
});
afterEach(cleanup);

describe("Skill Evals tab (AC-58, AC-59, AC-68)", () => {
  it("AC-58: lists the skill's cases with New eval case and run history, but no metric tiles and no Compare", () => {
    setup({ agents: [agent("a1", "Linked", true)], links: { a1: [{ skill_id: "sk1" }] } });
    render(tree(skill(true)));
    expect(screen.getByText("skill case")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New eval case" })).toBeInTheDocument();
    expect(screen.queryByTestId("metric-tiles")).toBeNull();
    expect(screen.queryByRole("button", { name: "Compare" })).toBeNull();
  });

  it("AC-59: defaults the host to the first enabled agent that links the skill and sends it with Run all evals", () => {
    setup({
      agents: [agent("a0", "Off", false), agent("a1", "Linked", true), agent("a2", "Other", true)],
      links: { a0: [{ skill_id: "sk1" }], a1: [{ skill_id: "sk1" }], a2: [] },
    });
    render(tree(skill(true)));
    expect(screen.getByRole("combobox", { name: "Host agent" })).toHaveValue("a1");
    fireEvent.click(screen.getByRole("button", { name: "Run all evals" }));
    expect(h.startMutate.mock.calls[0]![0]).toEqual({ owner: SKILL_OWNER, hostAgentId: "a1" });
  });

  it("AC-59: with no linked agent there is no default host, Run all evals is disabled, and picking a host enables it", () => {
    setup({ agents: [agent("a1", "Other", true), agent("a2", "Off", false)], links: { a1: [], a2: [] } });
    render(tree(skill(true)));
    const select = screen.getByRole("combobox", { name: "Host agent" });
    expect(select).toHaveValue("");
    const run = screen.getByRole("button", { name: "Run all evals" });
    expect(run).toBeDisabled();
    expect(screen.getByText("Pick a host agent", { selector: "span" })).toBeInTheDocument();
    // A disabled agent is listed, marked, and can host a run.
    expect(within(select).getByRole("option", { name: "Off (disabled)" })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: "a2" } });
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeEnabled();
  });

  it("AC-68: a skill that is switched off can still run, full and single case, with the host id in the request", () => {
    setup({ agents: [agent("a1", "Linked", true)], links: { a1: [{ skill_id: "sk1" }] } });
    render(tree(skill(false)));
    fireEvent.click(screen.getByRole("button", { name: "Run all evals" }));
    fireEvent.click(screen.getByRole("button", { name: "Run case skill case" }));
    expect(h.startMutate.mock.calls[0]![0]).toEqual({ owner: SKILL_OWNER, hostAgentId: "a1" });
    expect(h.startMutate.mock.calls[1]![0]).toEqual({ owner: SKILL_OWNER, caseId: "c1", hostAgentId: "a1" });
  });
});
