/* Pure helpers for MultiRunResults. */
import type { FindingRecord, MultiRunColumn, MultiRunFinding } from "@devdigest/shared";

/** A column finding as the shared FindingCard / drawer expect it (drops the run attribution). */
export function toFindingRecord(f: MultiRunFinding): FindingRecord {
  const { run_id: _run, agent_id: _agent, ...rest } = f;
  // The multi-run response types severity/category as free text; the card falls back for unknown values.
  return rest as FindingRecord;
}

/** Run ids of the columns that are still running. */
export function runningRunIds(columns: readonly MultiRunColumn[]): string[] {
  return columns.filter((c) => c.status === "running").map((c) => c.run_id);
}

/**
 * The failure to toast once for a multi-run: the previous poll had running columns, none is running
 * now, and a column failed (AC-36). `prevRunning` is null on the first load, so opening an already
 * finished run never toasts.
 */
export function failureToastFor(
  prevRunning: readonly string[] | null,
  columns: readonly MultiRunColumn[],
): MultiRunColumn | null {
  if (!prevRunning || prevRunning.length === 0) return null;
  if (runningRunIds(columns).length > 0) return null;
  return columns.find((c) => c.status === "failed") ?? null;
}

/** Shorten a tab label; the full text stays in the detail header's tooltip. */
export function shortLabel(text: string, max = 24): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
