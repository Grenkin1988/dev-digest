import type {
  BriefMissingInput,
  BriefMissingReason,
  BriefRisk,
  BriefRiskRef,
  PrBriefRecord,
} from "@devdigest/shared";
import { SEVERITY_RANK, SHORT_SHA_LENGTH } from "./constants";

/** Risks ordered high, then medium, then low; the model's order is kept within a severity. */
export function sortRisks(risks: readonly BriefRisk[]): BriefRisk[] {
  return risks
    .map((risk, index) => ({ risk, index }))
    .sort((a, b) => SEVERITY_RANK[a.risk.severity] - SEVERITY_RANK[b.risk.severity] || a.index - b.index)
    .map(({ risk }) => risk);
}

/** `path`, `path:a` or `path:a-b`. */
export function formatRef(ref: BriefRiskRef): string {
  const { file, line_start: a, line_end: b } = ref;
  if (a === undefined) return file;
  return b === undefined || b === a ? `${file}:${a}` : `${file}:${a}-${b}`;
}

/** Files changed deep link: `<base>?tab=diff&file=<encoded>[&line=n]` (line only when a positive integer). */
export function diffHref(base: string, file: string, line?: number | null): string {
  const href = `${base}?tab=diff&file=${encodeURIComponent(file)}`;
  return line != null && Number.isInteger(line) && line > 0 ? `${href}&line=${line}` : href;
}

/** First 7 characters of a SHA. */
export function shortSha(sha: string): string {
  return sha.slice(0, SHORT_SHA_LENGTH);
}

/** One line of the "Missing data" note. */
export type MissingItem =
  | { kind: "missing"; input: BriefMissingInput; ref: string; reason: BriefMissingReason }
  | { kind: "truncated" }
  | { kind: "dropped"; count: number };

/** What the brief could not use: missing inputs, a truncated PR body, dropped docs. */
export function missingItems(brief: PrBriefRecord): MissingItem[] {
  const items: MissingItem[] = brief.missing.map((m) => ({
    kind: "missing",
    input: m.input,
    ref: m.ref ?? "",
    reason: m.reason,
  }));
  if (brief.inputs.some((i) => i.kind === "body" && i.truncated)) items.push({ kind: "truncated" });
  const dropped = brief.inputs.filter((i) => i.kind === "doc" && i.dropped).length;
  if (dropped > 0) items.push({ kind: "dropped", count: dropped });
  return items;
}
