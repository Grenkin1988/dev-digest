import type { BlastDegradedReason, BlastView } from "@/lib/hooks/blast";

/** Commit that caller `file:line` links point at: the index's SHA, else the PR head. */
export function linkSha(view: Pick<BlastView, "indexed_sha">, headSha: string): string {
  return view.indexed_sha ? view.indexed_sha : headSha;
}

/** next-intl key (inside the `blast` namespace) of the degraded explanation. */
export function reasonKey(reason: BlastDegradedReason): `degraded.reason.${BlastDegradedReason}` {
  return `degraded.reason.${reason}`;
}

/** A resync can only help when the feature is on. */
export function canResync(reason: BlastDegradedReason | null): boolean {
  return reason !== null && reason !== "flag_off";
}

/** The first symbol group starts open; the rest start collapsed. */
export function initialOpen(downstream: { symbol: string }[]): string | null {
  return downstream[0]?.symbol ?? null;
}

/** Stable React key of a caller row. */
export function callerKey(c: { file: string; line: number; name: string }): string {
  return `${c.file}:${c.line}:${c.name}`;
}
