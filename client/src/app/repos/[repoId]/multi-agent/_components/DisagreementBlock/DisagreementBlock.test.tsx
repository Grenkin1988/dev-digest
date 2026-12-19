/* DisagreementBlock — AC-39, AC-40, AC-42, AC-44 (grouping itself is server-side). */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MultiRunColumn, MultiRunGroup } from "@devdigest/shared";
import multiAgent from "../../../../../../../messages/en/multiAgent.json";
import { DisagreementBlock } from "./DisagreementBlock";

afterEach(cleanup);

const col = (run_id: string, agent_name: string | null, status: MultiRunColumn["status"] = "done"): MultiRunColumn => ({
  run_id,
  agent_id: agent_name ? `id-${run_id}` : null,
  agent_name,
  status,
  error: null,
  duration_ms: 1000,
  cost_usd: 0.01,
  findings: [],
});

const COLUMNS = [col("r1", "Architecture"), col("r2", "Performance"), col("r3", "Security", "running")];

const verdict = (run_id: string, v: MultiRunGroup["verdicts"][number]["verdict"], count = 0) => ({
  run_id,
  agent_id: `id-${run_id}`,
  verdict: v,
  count,
  finding_ids: [],
});

const GROUPS: MultiRunGroup[] = [
  {
    file: "src/api/limit.ts",
    start_line: 10,
    end_line: 22,
    is_conflict: true,
    verdicts: [verdict("r1", "WARNING", 2), verdict("r2", "did_not_flag"), verdict("r3", "pending")],
  },
  {
    file: "src/db/q.ts",
    start_line: 5,
    end_line: 5,
    is_conflict: false,
    verdicts: [verdict("r1", "SUGGESTION", 1), verdict("r2", "SUGGESTION", 1), verdict("r3", "did_not_run")],
  },
];

function renderBlock(columns = COLUMNS, groups = GROUPS) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ multiAgent }}>
      <DisagreementBlock columns={columns} groups={groups} />
    </NextIntlClientProvider>,
  );
}

describe("DisagreementBlock", () => {
  it("AC-39: is hidden with fewer than 2 runs and shown with 2 or more", () => {
    const { container } = renderBlock([col("r1", "Architecture")]);
    // Expected: nothing rendered for a single run.
    expect(container).toBeEmptyDOMElement();
    cleanup();
    renderBlock();
    // Expected: the heading appears with 2+ runs.
    expect(screen.getByText("Where agents disagree")).toBeInTheDocument();
  });

  it("AC-40: each row shows the file and range and one verdict per agent", () => {
    renderBlock();
    const row = screen.getByText("src/api/limit.ts:10-22").closest("li")!;
    // Expected: severity with ×count above 1, did not flag, pending — attributed to the agent names.
    expect(within(row).getByText("Architecture")).toBeInTheDocument();
    expect(within(row).getByText("WARNING ×2")).toBeInTheDocument();
    expect(within(row).getByText("did not flag")).toBeInTheDocument();
    expect(within(row).getByText("pending")).toBeInTheDocument();
    expect(within(row).getByText("CONFLICT")).toBeInTheDocument();
    const other = screen.getByText("src/db/q.ts:5-5").closest("li")!;
    // Expected: a count of 1 shows only the severity; a failed agent reads "did not run"; no conflict tag.
    expect(within(other).getAllByText("SUGGESTION")).toHaveLength(2);
    expect(within(other).getByText("did not run")).toBeInTheDocument();
    expect(within(other).queryByText("CONFLICT")).not.toBeInTheDocument();
  });

  it("AC-40: a deleted agent's verdict is labelled Deleted agent", () => {
    renderBlock([col("r1", "Architecture"), col("r2", null)], [
      { ...GROUPS[0]!, verdicts: [verdict("r1", "WARNING", 1), verdict("r2", "did_not_flag")] },
    ]);
    // Expected: no empty name.
    expect(screen.getByText("Deleted agent")).toBeInTheDocument();
  });

  it("AC-42: Show only conflicts is off by default and filters to conflict groups when on", () => {
    renderBlock();
    const toggle = screen.getByRole("switch", { name: "Show only conflicts" });
    // Expected: default off, both groups visible.
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("src/db/q.ts:5-5")).toBeInTheDocument();
    fireEvent.click(toggle);
    // Expected: only the conflict group remains.
    expect(screen.getByText("src/api/limit.ts:10-22")).toBeInTheDocument();
    expect(screen.queryByText("src/db/q.ts:5-5")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByText("src/db/q.ts:5-5")).toBeInTheDocument();
  });

  it("AC-44: shows an empty state when there are no groups", () => {
    renderBlock(COLUMNS, []);
    // Expected: the empty text instead of rows.
    expect(screen.getByText("No overlapping findings yet")).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("AC-44: the empty state also shows when the conflicts filter leaves nothing", () => {
    renderBlock(COLUMNS, [GROUPS[1]!]);
    fireEvent.click(screen.getByRole("switch", { name: "Show only conflicts" }));
    // Expected: no conflict group → the empty text.
    expect(screen.getByText("No overlapping findings yet")).toBeInTheDocument();
  });
});
