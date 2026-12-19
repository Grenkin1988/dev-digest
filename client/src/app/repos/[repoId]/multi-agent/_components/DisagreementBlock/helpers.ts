/* Pure helpers for DisagreementBlock. */
import type { MultiRunGroup, MultiRunVerdict } from "@devdigest/shared";

export type VerdictLabelKey = "critical" | "warning" | "suggestion" | "didNotFlag" | "didNotRun" | "pending";

const KEYS: Record<MultiRunVerdict["verdict"], VerdictLabelKey> = {
  CRITICAL: "critical",
  WARNING: "warning",
  SUGGESTION: "suggestion",
  did_not_flag: "didNotFlag",
  did_not_run: "didNotRun",
  pending: "pending",
};

/** Key under `multiAgent.disagree.verdict.*` for a verdict. */
export function verdictLabelKey(verdict: MultiRunVerdict["verdict"]): VerdictLabelKey {
  return KEYS[verdict];
}

/** A verdict that carries a severity (the agent flagged the location). */
export function isSeverityVerdict(verdict: MultiRunVerdict["verdict"]): boolean {
  return verdict === "CRITICAL" || verdict === "WARNING" || verdict === "SUGGESTION";
}

/** All groups, or only the conflicts (AC-42). Order is the server's (AC-41). */
export function visibleGroups(groups: readonly MultiRunGroup[], onlyConflicts: boolean): MultiRunGroup[] {
  return onlyConflicts ? groups.filter((g) => g.is_conflict) : [...groups];
}
