import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import runs from "../../../../../../../../../../messages/en/runs.json";
import { TraceBody } from "./TraceBody";

afterEach(cleanup);

const BASE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, cost_usd: 0.06, findings: 0, grounding: "0/0 passed" },
  prompt_assembly: { system: "sys", skills: null, memory: null, specs: null, user: "Review PR #482" },
  tool_calls: [],
  raw_output: "{}",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

function renderBody(trace: RunTrace) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs }}>
      <div data-theme="dark">
        <TraceBody trace={trace} findings={[]} />
      </div>
    </NextIntlClientProvider>,
  );
}

describe("TraceBody — Specs read and the project-context block (AC-37, AC-39)", () => {
  it("lists one row per doc: injected with tokens, skipped with the status, plus origin and PR marker", () => {
    const specs = "<untrusted source=\"specs/public-api.md\">\n" + "x".repeat(400) + "\n</untrusted>";
    renderBody({
      ...BASE,
      specs_read: ["specs/public-api.md", "docs/arch/layering.md"],
      project_docs: [
        { path: "specs/public-api.md", origin: { kind: "agent" }, tokens: 1240, status: "injected", changed_in_pr: false },
        { path: "docs/arch/layering.md", origin: { kind: "skill", skill_name: "Breaking change" }, tokens: 610, status: "injected", changed_in_pr: true },
        { path: "docs/huge.md", origin: { kind: "agent" }, tokens: 30000, status: "too_large", changed_in_pr: false },
        { path: "specs/old-api.md", origin: { kind: "agent" }, tokens: 0, status: "missing", changed_in_pr: false },
        { path: "docs/late.md", origin: { kind: "agent" }, tokens: 900, status: "over_budget", changed_in_pr: false },
      ],
      prompt_assembly: { ...BASE.prompt_assembly, specs },
    });

    const rows = screen.getAllByTestId("spec-doc");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("specs/public-api.md");
    expect(rows[0]).toHaveTextContent("≈ 1,240 tok");
    expect(rows[1]).toHaveTextContent("≈ 610 tok");
    expect(rows[1]).toHaveTextContent("from skill: Breaking change");
    expect(rows[1]).toHaveTextContent("(changed in PR)");
    expect(rows[2]).toHaveTextContent("too_large");
    expect(rows[2]).not.toHaveTextContent("tok");
    expect(rows[3]).toHaveTextContent("missing");
    expect(rows[4]).toHaveTextContent("over_budget");
    expect(within(rows[0]!).queryByText("(changed in PR)")).not.toBeInTheDocument();

    // the prompt block carries the new label with an estimate of the block
    fireEvent.click(screen.getByText("Prompt assembly"));
    expect(screen.getByText(/Project context — attached docs \(untrusted\) · ≈\d+ tok/)).toBeInTheDocument();
  });

  it("an old trace without project_docs lists specs_read paths as before", () => {
    renderBody({ ...BASE, specs_read: ["specs/a.md", "specs/b.md"] });
    expect(screen.queryByTestId("spec-doc")).not.toBeInTheDocument();
    expect(screen.getByText("specs/a.md")).toBeInTheDocument();
    expect(screen.getByText("specs/b.md")).toBeInTheDocument();
  });

  it("shows 'none' for an empty old trace and for an empty project_docs list", () => {
    renderBody(BASE);
    expect(screen.getByText("Specs read").parentElement).toHaveTextContent("none");
    cleanup();
    renderBody({ ...BASE, project_docs: [] });
    expect(screen.getByText("Specs read").parentElement).toHaveTextContent("none");
  });
});
