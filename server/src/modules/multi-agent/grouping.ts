/**
 * Pure grouping of a multi-run's findings (no I/O, no clock).
 *
 * A *location group* is the findings of one exact file path whose closed line
 * ranges intersect, chained transitively. Each agent column gets one verdict per
 * group (SPEC-05 Definitions).
 */
import type { MultiRunGroup, MultiRunVerdict } from '@devdigest/shared';

const SEVERITY_ORDER = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const;
type SeverityName = (typeof SEVERITY_ORDER)[number];

export interface GroupFinding {
  id: string;
  file: string;
  startLine: number;
  endLine: number;
  /** Free text in the DB; anything outside the Severity enum is ignored. */
  severity: string;
  dismissedAt: string | null;
}

export interface GroupColumn {
  runId: string;
  agentId: string | null;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  findings: GroupFinding[];
}

/** Swap a reversed range so that `start <= end`. */
export function normalizeRange(start: number, end: number): { start: number; end: number } {
  return end < start ? { start: end, end: start } : { start, end };
}

/** Lower is more severe; -1 for text outside the enum. */
function rank(severity: string): number {
  return (SEVERITY_ORDER as readonly string[]).indexOf(severity);
}

interface Item {
  runId: string;
  finding: GroupFinding;
  start: number;
  end: number;
}

interface Cluster {
  file: string;
  start: number;
  end: number;
  items: Item[];
}

function clusterFile(file: string, items: Item[]): Cluster[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Cluster[] = [];
  for (const item of sorted) {
    const last = out[out.length - 1];
    if (last && item.start <= last.end) {
      last.end = Math.max(last.end, item.end);
      last.items.push(item);
    } else {
      out.push({ file, start: item.start, end: item.end, items: [item] });
    }
  }
  return out;
}

function verdictFor(column: GroupColumn, items: Item[]): MultiRunVerdict {
  const base = { run_id: column.runId, agent_id: column.agentId };
  if (column.status === 'running') return { ...base, verdict: 'pending', count: 0, finding_ids: [] };
  if (column.status !== 'done') return { ...base, verdict: 'did_not_run', count: 0, finding_ids: [] };
  const own = items.filter((i) => i.runId === column.runId);
  if (own.length === 0) return { ...base, verdict: 'did_not_flag', count: 0, finding_ids: [] };
  const top = own.reduce((best, i) => (rank(i.finding.severity) < rank(best) ? i.finding.severity : best), own[0]!.finding.severity);
  return {
    ...base,
    verdict: top as SeverityName,
    count: own.length,
    finding_ids: own.map((i) => i.finding.id),
  };
}

/** Conflict: a done agent that did not flag the group, or flaggers whose top severities differ. */
function isConflict(verdicts: MultiRunVerdict[]): boolean {
  if (verdicts.some((v) => v.verdict === 'did_not_flag')) return true;
  const flagged = new Set(
    verdicts.filter((v) => rank(v.verdict) >= 0).map((v) => v.verdict),
  );
  return flagged.size > 1;
}

export function groupFindings(columns: GroupColumn[]): MultiRunGroup[] {
  const byFile = new Map<string, Item[]>();
  for (const column of columns) {
    for (const finding of column.findings) {
      if (finding.dismissedAt !== null || rank(finding.severity) < 0) continue;
      const { start, end } = normalizeRange(finding.startLine, finding.endLine);
      const list = byFile.get(finding.file) ?? [];
      list.push({ runId: column.runId, finding, start, end });
      byFile.set(finding.file, list);
    }
  }

  const groups: { group: MultiRunGroup; top: number }[] = [];
  for (const [file, items] of byFile) {
    for (const cluster of clusterFile(file, items)) {
      const verdicts = columns.map((c) => verdictFor(c, cluster.items));
      const top = Math.min(...cluster.items.map((i) => rank(i.finding.severity)));
      groups.push({
        top,
        group: {
          file,
          start_line: cluster.start,
          end_line: cluster.end,
          is_conflict: isConflict(verdicts),
          verdicts,
        },
      });
    }
  }

  groups.sort(
    (a, b) =>
      a.top - b.top ||
      (a.group.file < b.group.file ? -1 : a.group.file > b.group.file ? 1 : 0) ||
      a.group.start_line - b.group.start_line,
  );
  return groups.map((g) => g.group);
}
