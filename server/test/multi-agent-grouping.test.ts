import { describe, it, expect } from 'vitest';
import {
  groupFindings,
  normalizeRange,
  type GroupColumn,
  type GroupFinding,
} from '../src/modules/multi-agent/grouping.js';

/**
 * Pure grouping of a multi-run's findings into location groups, with one verdict
 * per agent column (SPEC-05 Definitions, AC-40, AC-41, AC-43, AC-44).
 */
let seq = 0;
function f(
  file: string,
  startLine: number,
  endLine: number,
  severity = 'WARNING',
  extra: Partial<GroupFinding> = {},
): GroupFinding {
  return { id: `f${seq++}`, file, startLine, endLine, severity, dismissedAt: null, ...extra };
}
function col(
  runId: string,
  status: GroupColumn['status'],
  findings: GroupFinding[] = [],
  agentId: string | null = `agent-${runId}`,
): GroupColumn {
  return { runId, agentId, status, findings };
}

describe('normalizeRange', () => {
  it('swaps a reversed range and keeps an ordered one', () => {
    // A reversed range (end < start) is swapped; an ordered one is unchanged.
    expect(normalizeRange(10, 4)).toEqual({ start: 4, end: 10 });
    expect(normalizeRange(4, 10)).toEqual({ start: 4, end: 10 });
  });
});

describe('groupFindings', () => {
  it('returns no groups when there are no findings', () => {
    // AC-44: nothing to group.
    expect(groupFindings([col('a', 'done'), col('b', 'done')])).toEqual([]);
  });

  it('groups overlapping findings of two agents and attributes each to its run and agent', () => {
    const a = f('src/x.ts', 10, 12, 'CRITICAL');
    const b = f('src/x.ts', 12, 15, 'CRITICAL');
    const groups = groupFindings([col('a', 'done', [a]), col('b', 'done', [b])]);
    // One group covering the union of both ranges.
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ file: 'src/x.ts', start_line: 10, end_line: 15 });
    // AC-43: each verdict names its run id, agent id and finding ids.
    expect(groups[0]!.verdicts).toEqual([
      { run_id: 'a', agent_id: 'agent-a', verdict: 'CRITICAL', count: 1, finding_ids: [a.id] },
      { run_id: 'b', agent_id: 'agent-b', verdict: 'CRITICAL', count: 1, finding_ids: [b.id] },
    ]);
    // Same severity from every agent, nobody silent: not a conflict.
    expect(groups[0]!.is_conflict).toBe(false);
  });

  it('treats a reversed range like its swapped form', () => {
    const groups = groupFindings([
      col('a', 'done', [f('src/x.ts', 20, 10)]),
      col('b', 'done', [f('src/x.ts', 15, 15)]),
    ]);
    // [20,10] is [10,20]; it contains line 15, so there is one group 10..20.
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ start_line: 10, end_line: 20 });
  });

  it('chains overlaps transitively (A~B, B~C gives one group)', () => {
    const groups = groupFindings([
      col('a', 'done', [f('src/x.ts', 1, 5), f('src/x.ts', 9, 12)]),
      col('b', 'done', [f('src/x.ts', 5, 9)]),
    ]);
    // 1-5 touches 5-9 (line 5) and 5-9 touches 9-12 (line 9): one group 1..12.
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ start_line: 1, end_line: 12 });
  });

  it('keeps disjoint ranges and different files in separate groups (exact path match)', () => {
    const groups = groupFindings([
      col('a', 'done', [f('src/x.ts', 1, 3), f('src/x.ts', 4, 6), f('src/X.ts', 1, 3)]),
    ]);
    // 3 and 4 do not intersect, and "src/X.ts" is a different path from "src/x.ts".
    expect(groups).toHaveLength(3);
  });

  it('excludes dismissed findings and severities outside the enum', () => {
    const kept = f('src/x.ts', 1, 2, 'SUGGESTION');
    const groups = groupFindings([
      col('a', 'done', [
        kept,
        f('src/x.ts', 1, 2, 'WARNING', { dismissedAt: '2026-01-01T00:00:00.000Z' }),
        f('src/y.ts', 1, 2, 'BLOCKER'),
      ]),
    ]);
    // Only the live, known-severity finding forms a group; the dismissed one is not counted.
    expect(groups).toHaveLength(1);
    expect(groups[0]!.verdicts[0]).toMatchObject({ count: 1, finding_ids: [kept.id] });
  });

  it('gives each agent the highest severity and the count of its findings in the group', () => {
    const groups = groupFindings([
      col('a', 'done', [f('src/x.ts', 1, 5, 'SUGGESTION'), f('src/x.ts', 3, 4, 'CRITICAL')]),
      col('b', 'done', [f('src/x.ts', 2, 2, 'WARNING')]),
    ]);
    const [va, vb] = groups[0]!.verdicts;
    // Agent a: two findings, highest CRITICAL. Agent b: one WARNING.
    expect(va).toMatchObject({ verdict: 'CRITICAL', count: 2 });
    expect(vb).toMatchObject({ verdict: 'WARNING', count: 1 });
  });

  it('maps every column status to a verdict', () => {
    const groups = groupFindings([
      col('a', 'done', [f('src/x.ts', 1, 1, 'WARNING')]),
      col('b', 'done'),
      col('c', 'failed'),
      col('d', 'cancelled'),
      col('e', 'running'),
    ]);
    const byRun = Object.fromEntries(groups[0]!.verdicts.map((v) => [v.run_id, v]));
    // done+finding: severity; done+none: did_not_flag; failed/cancelled: did_not_run; running: pending.
    expect(byRun.a).toMatchObject({ verdict: 'WARNING', count: 1 });
    expect(byRun.b).toMatchObject({ verdict: 'did_not_flag', count: 0, finding_ids: [] });
    expect(byRun.c).toMatchObject({ verdict: 'did_not_run', count: 0 });
    expect(byRun.d).toMatchObject({ verdict: 'did_not_run', count: 0 });
    expect(byRun.e).toMatchObject({ verdict: 'pending', count: 0 });
  });

  it('flags a conflict when a done agent did not flag the group', () => {
    const groups = groupFindings([
      col('a', 'done', [f('src/x.ts', 1, 1, 'WARNING')]),
      col('b', 'done'),
    ]);
    // b reviewed the PR and stayed silent: conflict.
    expect(groups[0]!.is_conflict).toBe(true);
  });

  it('flags a conflict when flagging agents disagree on the highest severity', () => {
    const groups = groupFindings([
      col('a', 'done', [f('src/x.ts', 1, 1, 'WARNING')]),
      col('b', 'done', [f('src/x.ts', 1, 1, 'CRITICAL')]),
    ]);
    // Everyone flagged, but WARNING vs CRITICAL differ.
    expect(groups[0]!.is_conflict).toBe(true);
  });

  it('is not a conflict when the only silent agents failed, were cancelled or are still running', () => {
    const groups = groupFindings([
      col('a', 'done', [f('src/x.ts', 1, 1, 'WARNING')]),
      col('b', 'failed'),
      col('c', 'cancelled'),
      col('d', 'running'),
    ]);
    // Agents that did not (yet) run cannot disagree.
    expect(groups[0]!.is_conflict).toBe(false);
  });

  it('is not a conflict for a single agent', () => {
    const groups = groupFindings([col('a', 'done', [f('src/x.ts', 1, 1)])]);
    // No other done agent to be silent or to differ.
    expect(groups[0]!.is_conflict).toBe(false);
  });

  it('orders groups by highest severity, then file, then first line', () => {
    const groups = groupFindings([
      col('a', 'done', [
        f('b.ts', 1, 1, 'WARNING'),
        f('a.ts', 9, 9, 'WARNING'),
        f('a.ts', 2, 2, 'WARNING'),
        f('z.ts', 5, 5, 'SUGGESTION'),
        f('z.ts', 50, 50, 'CRITICAL'),
      ]),
    ]);
    // CRITICAL first; WARNINGs by file then line; SUGGESTION last.
    expect(groups.map((g) => `${g.file}:${g.start_line}`)).toEqual([
      'z.ts:50',
      'a.ts:2',
      'a.ts:9',
      'b.ts:1',
      'z.ts:5',
    ]);
  });
});
