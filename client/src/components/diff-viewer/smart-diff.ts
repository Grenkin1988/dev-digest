/* Pure helpers for the role-grouped ("smart") diff: grouping, finding overlay,
   totals. React-free and directive-free. */
import type { FindingActionKind, FindingRecord, PrFile, SmartDiffGroup, SmartDiffRole } from "@devdigest/shared";
import { SEVERITY_LEVELS, type CounterSeverity } from "@/components/severity-counters";
import { lineKey } from "./comments";
import type { Line } from "./helpers";

/** What the viewer needs to render and act on review findings inline. */
export interface DiffFindingApi {
  findings: FindingRecord[];
  /** When false, finding cards are hidden (the dot, bar and label stay). */
  show: boolean;
  pendingId?: string | null;
  onAction: (f: FindingRecord, action: FindingActionKind) => void;
  repoFullName?: string | null;
  headSha?: string | null;
}

export interface RoleFiles {
  role: SmartDiffRole;
  files: PrFile[];
}

/**
 * Files per role, following the server's group order and keeping GitHub order
 * inside a group. A file the server didn't list falls back to `core` so nothing
 * disappears. Empty groups are dropped.
 */
export function groupFilesByRole(files: PrFile[], groups: SmartDiffGroup[]): RoleFiles[] {
  const roleByPath = new Map<string, SmartDiffRole>();
  for (const g of groups) for (const f of g.files) roleByPath.set(f.path, g.role);

  const filesByRole = new Map<SmartDiffRole, PrFile[]>();
  for (const file of files) {
    const role = roleByPath.get(file.path) ?? "core";
    filesByRole.set(role, [...(filesByRole.get(role) ?? []), file]);
  }

  const out: RoleFiles[] = [];
  const seen = new Set<SmartDiffRole>();
  const order: SmartDiffRole[] = [...groups.map((g) => g.role), "core"];
  for (const role of order) {
    if (seen.has(role)) continue;
    seen.add(role);
    const roleFiles = filesByRole.get(role);
    if (roleFiles && roleFiles.length > 0) out.push({ role, files: roleFiles });
  }
  return out;
}

export function findingsForFile(findings: FindingRecord[], path: string): FindingRecord[] {
  return findings.filter((f) => f.file === path);
}

/**
 * Findings whose file is not among the diff's files (e.g. the file list GitHub
 * returned is shorter than the reviewer's git diff). Rendered after the diff so
 * they are never silently dropped.
 */
export function findingsOutsideFiles(findings: FindingRecord[], files: PrFile[]): FindingRecord[] {
  const paths = new Set(files.map((f) => f.path));
  return findings.filter((f) => !paths.has(f.file));
}

/** Findings indexed by file path. */
export function findingsByPath(findings: FindingRecord[]): Map<string, FindingRecord[]> {
  const map = new Map<string, FindingRecord[]>();
  for (const f of findings) map.set(f.file, [...(map.get(f.file) ?? []), f]);
  return map;
}

/** Number of files (not findings) in a group that carry at least one finding. */
export function groupFindingFileCount(
  groupFiles: PrFile[],
  byPath: Map<string, FindingRecord[]>,
): number {
  return groupFiles.filter((f) => (byPath.get(f.path)?.length ?? 0) > 0).length;
}

/**
 * Split findings into those anchored to a rendered line (`RIGHT:start_line`) and
 * the rest, which are surfaced separately so nothing is silently dropped.
 */
export function partitionFindings(
  findings: FindingRecord[],
  renderedKeys: Set<string>,
): { matched: Map<string, FindingRecord[]>; unanchored: FindingRecord[] } {
  const matched = new Map<string, FindingRecord[]>();
  const unanchored: FindingRecord[] = [];
  for (const f of findings) {
    const key = lineKey("RIGHT", f.start_line);
    if (key && renderedKeys.has(key)) {
      matched.set(key, [...(matched.get(key) ?? []), f]);
    } else {
      unanchored.push(f);
    }
  }
  return { matched, unanchored };
}

/** Findings anchored to a parsed line (new-side line number only). */
export function findingsOnLine(ln: Line, matched: Map<string, FindingRecord[]>): FindingRecord[] {
  if (matched.size === 0 || ln.kind === "del" || ln.kind === "hunk") return [];
  const key = lineKey("RIGHT", ln.newNo);
  return (key && matched.get(key)) || [];
}

/** Highest severity present, or null (INFO is not surfaced). */
export function topSeverity(findings: FindingRecord[]): CounterSeverity | null {
  for (const level of SEVERITY_LEVELS) {
    if (findings.some((f) => f.severity === level)) return level;
  }
  return null;
}

export function diffTotals(files: PrFile[]): { files: number; additions: number; deletions: number } {
  return {
    files: files.length,
    additions: files.reduce((n, f) => n + (f.additions ?? 0), 0),
    deletions: files.reduce((n, f) => n + (f.deletions ?? 0), 0),
  };
}
