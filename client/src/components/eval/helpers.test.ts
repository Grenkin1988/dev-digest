import { describe, it, expect } from "vitest";
import type { EvalCaseListItem, EvalSuiteRun } from "@devdigest/shared";
import {
  activeRun,
  canCompare,
  costDelta,
  datasetsDiffer,
  deltaDirection,
  finishedRuns,
  firstItemBadge,
  formatMetric,
  isCountedRun,
  lastStatusLabel,
  latestCountedRuns,
  metricDeltas,
  orderPair,
  passCount,
  pollInterval,
  promoteState,
  resultLine,
  scopeLabelKey,
  toggleSelected,
} from "./helpers";

let n = 0;
function run(over: Partial<EvalSuiteRun> = {}): EvalSuiteRun {
  n += 1;
  return {
    id: `run-${n}`,
    owner_kind: "agent",
    owner_id: "agent-1",
    scope: "full",
    status: "done",
    progress: { done: 8, total: 8 },
    dataset_version: 3,
    agent_version: 2,
    skill_versions: [],
    provider: "mock",
    model: "m",
    strategy: "single_pass",
    recall: 0.75,
    precision: 0.6,
    citation_accuracy: 1,
    invalid_citations: 0,
    passed: 6,
    scored: 8,
    cost_usd: 0.01,
    duration_ms: 1000,
    ran_at: `2026-12-0${(n % 9) + 1}T10:00:00Z`,
    error: null,
    host_agent_id: null,
    ...over,
  };
}

describe("latestCountedRuns (AC-27)", () => {
  it("takes the newest done or partial full runs, skipping active and failed ones", () => {
    const queued = run({ status: "queued" });
    const failed = run({ status: "failed" });
    const partial = run({ status: "partial" });
    const done = run({ status: "done" });
    const old = run({ status: "done" });
    const res = latestCountedRuns([queued, failed, partial, done, old]);
    expect(res.latest).toBe(partial);
    expect(res.previous).toBe(done);
  });

  it("has no previous run after the first counted one, and nothing when none is counted", () => {
    const only = run();
    expect(latestCountedRuns([only])).toEqual({ latest: only, previous: null });
    expect(latestCountedRuns([run({ status: "failed" })])).toEqual({ latest: null, previous: null });
    expect(latestCountedRuns([])).toEqual({ latest: null, previous: null });
  });

  it("ignores single-case runs", () => {
    const single = run({ scope: "single_case" });
    const full = run();
    expect(latestCountedRuns([single, full]).latest).toBe(full);
  });
});

describe("metricDeltas (AC-27)", () => {
  it("is null without a previous run", () => {
    expect(metricDeltas(run(), null)).toBeNull();
  });

  it("gives signed percentage points, pass-rate points and the invalid-citation count change", () => {
    const prev = run({ recall: 0.7, precision: 0.7, citation_accuracy: 0.9, invalid_citations: 1, passed: 4, scored: 8 });
    const next = run({ recall: 0.75, precision: 0.6, citation_accuracy: 1, invalid_citations: 0, passed: 6, scored: 8 });
    expect(metricDeltas(next, prev)).toEqual({ recall: 5, precision: -10, citation: 10, pass: 25, invalid: -1 });
  });

  it("is null for a metric that is n/a on either side", () => {
    const d = metricDeltas(run({ recall: null }), run({ recall: 0.5, precision: null }));
    expect(d?.recall).toBeNull();
    expect(d?.precision).toBeNull();
  });
});

describe("formatMetric / deltaDirection", () => {
  it("rounds to a whole percent and shows the n/a text for null, never 0%", () => {
    expect(formatMetric(0.755, "n/a")).toBe("76%");
    expect(formatMetric(0, "n/a")).toBe("0%");
    expect(formatMetric(null, "n/a")).toBe("n/a");
  });
  it("classifies a delta", () => {
    expect([deltaDirection(3), deltaDirection(-1), deltaDirection(0)]).toEqual(["up", "down", "same"]);
  });
});

describe("case rows (AC-28)", () => {
  const base = { last_result: null } as Pick<EvalCaseListItem, "last_result">;
  const ran = { last_result: { status: "failed", expected_count: 2, got_count: 1 } } as Pick<EvalCaseListItem, "last_result">;

  it("has no result line and reads 'never run' before the first run", () => {
    expect(resultLine(base)).toBeNull();
    expect(lastStatusLabel(base)).toBe("never_run");
  });
  it("reports expected and got counts and the last status", () => {
    expect(resultLine(ran)).toEqual({ expected: 2, got: 1 });
    expect(lastStatusLabel(ran)).toBe("failed");
  });
  it("badges the first expectation item as severity·category, or nothing for an empty list", () => {
    expect(firstItemBadge([{ kind: "must_find", file: "a", start_line: 1, severity: "CRITICAL", category: "security" }])).toBe("CRITICAL·security");
    expect(firstItemBadge([{ kind: "must_not_flag", file: "a", start_line: 1 }])).toBe("must_not_flag");
    expect(firstItemBadge([])).toBeNull();
  });
});

describe("polling and finish transitions (AC-26)", () => {
  it("polls every 2 s while a run is queued or running, otherwise never", () => {
    expect(pollInterval([run({ status: "queued" })])).toBe(2000);
    expect(pollInterval([run(), run({ status: "running" })])).toBe(2000);
    expect(pollInterval([run(), run({ status: "failed" })])).toBe(false);
    expect(pollInterval(undefined)).toBe(false);
  });

  it("reports a run that left an active state, once", () => {
    const active = run({ status: "running" });
    const done = { ...active, status: "done" as const };
    expect(finishedRuns([active], [done])).toEqual([done]);
    expect(finishedRuns([done], [done])).toEqual([]);
    expect(finishedRuns([active], [active])).toEqual([]);
    expect(finishedRuns(undefined, [done])).toEqual([]);
  });

  it("finds the run in flight", () => {
    const r = run({ status: "running" });
    expect(activeRun([run(), r])).toBe(r);
    expect(activeRun([run()])).toBeNull();
  });
});

describe("compare selection (AC-30, AC-31)", () => {
  it("toggles ids and enables Compare at exactly two", () => {
    let sel: string[] = [];
    sel = toggleSelected(sel, "a");
    expect(canCompare(sel)).toBe(false);
    sel = toggleSelected(sel, "b");
    expect(canCompare(sel)).toBe(true);
    sel = toggleSelected(sel, "c");
    expect(canCompare(sel)).toBe(false);
    expect(toggleSelected(sel, "a")).toEqual(["b", "c"]);
  });

  it("orders the pair older first and spots different dataset versions", () => {
    const a = run({ ran_at: "2026-12-02T00:00:00Z", dataset_version: 3 });
    const b = run({ ran_at: "2026-12-01T00:00:00Z", dataset_version: 4 });
    expect(orderPair(a, b)).toEqual([b, a]);
    expect(datasetsDiffer(a, b)).toBe(true);
    expect(datasetsDiffer(a, { dataset_version: 3 })).toBe(false);
  });

  it("gives no cost delta when either cost is unknown", () => {
    expect(costDelta(0.01, 0.03)).toBeCloseTo(0.02);
    expect(costDelta(null, 0.03)).toBeNull();
    expect(costDelta(0.01, null)).toBeNull();
  });
});

describe("isCountedRun / passCount (AC-56, AC-58)", () => {
  it("never counts a single-case run, whatever its status", () => {
    expect(isCountedRun(run({ scope: "single_case", status: "done" }))).toBe(false);
    expect(isCountedRun(run({ scope: "single_case", status: "partial" }))).toBe(false);
    expect(isCountedRun(run({ scope: "full", status: "done" }))).toBe(true);
    expect(isCountedRun(run({ scope: "full", status: "failed" }))).toBe(false);
  });

  it("takes Pass x/N from the newest counted run and ignores newer single-case and active runs", () => {
    const single = run({ scope: "single_case", passed: 1, scored: 1 });
    const queued = run({ status: "queued" });
    const counted = run({ passed: 3, scored: 4 });
    expect(passCount([single, queued, counted, run({ passed: 1, scored: 2 })])).toEqual({ passed: 3, scored: 4 });
  });

  it("is null while no counted run exists", () => {
    expect(passCount([])).toBeNull();
    expect(passCount([run({ scope: "single_case" })])).toBeNull();
  });

  it("a single-case run never changes the tiles or the deltas", () => {
    const latest = run({ recall: 0.8 });
    const previous = run({ recall: 0.7 });
    const single = run({ scope: "single_case", recall: 0.1 });
    const res = latestCountedRuns([single, latest, previous]);
    expect(res.latest).toBe(latest);
    expect(metricDeltas(res.latest!, res.previous)?.recall).toBe(10);
  });
});

describe("promoteState (AC-49, AC-50, AC-65)", () => {
  const versions = [{ version: 5 }, { version: 3 }];

  it("is enabled for an older version that has a stored snapshot", () => {
    expect(promoteState(run({ agent_version: 3 }), { version: 5 }, versions)).toBe("enabled");
  });

  it("is disabled for the current version of the agent, even when its snapshot exists", () => {
    expect(promoteState(run({ agent_version: 5 }), { version: 5 }, versions)).toBe("current");
  });

  it("is disabled with missing_snapshot for a version that has none (a legacy run)", () => {
    expect(promoteState(run({ agent_version: 1 }), { version: 5 }, versions)).toBe("missing_snapshot");
  });

  it("does not claim a snapshot is missing before the version list has loaded", () => {
    expect(promoteState(run({ agent_version: 3 }), { version: 5 }, undefined)).toBe("unknown");
  });
});

describe("scopeLabelKey (AC-56)", () => {
  it("marks single-case runs", () => {
    expect(scopeLabelKey("single_case")).toBe("scopeSingleCase");
    expect(scopeLabelKey("full")).toBe("scopeFull");
  });
});
