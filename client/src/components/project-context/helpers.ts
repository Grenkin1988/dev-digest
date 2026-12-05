/* Pure helpers shared by the Project Context picker, the agent/skill tabs and the page. */
import type { AttachedDoc, ProjectDoc, ProjectDocType } from "@devdigest/shared";

/** One row of the picker: a doc from the list, an attached doc, or an attached-but-missing path. */
export interface PickerRow {
  path: string;
  name: string;
  folder: string;
  type?: ProjectDocType;
  tokens?: number;
  tooLarge: boolean;
  missing: boolean;
  attached: boolean;
}

/** `docs/arch/layering.md` → name `layering.md`, folder `docs/arch/`. */
export function splitPath(path: string): { name: string; folder: string } {
  const i = path.lastIndexOf("/");
  return i < 0 ? { name: path, folder: "" } : { name: path.slice(i + 1), folder: path.slice(0, i + 1) };
}

function rowOf(d: { path: string; type?: ProjectDocType; tokens?: number; too_large?: boolean }, extra: { missing: boolean; attached: boolean }): PickerRow {
  return {
    path: d.path,
    ...splitPath(d.path),
    type: d.type,
    tokens: d.tokens,
    tooLarge: d.too_large ?? false,
    ...extra,
  };
}

/**
 * Rows for the picker: attached-but-missing paths first, then attached docs in their
 * stored order, then every other listed doc by path. An attached doc the list does not
 * contain (past the cap, or filtered out) is kept, using its own metadata.
 */
export function mergeAttached(docs: ProjectDoc[], attached: AttachedDoc[]): PickerRow[] {
  const attachedPaths = new Set(attached.map((a) => a.path));
  const listed = new Map(docs.map((d) => [d.path, d]));
  const missing = attached.filter((a) => a.missing).map((a) => rowOf(a, { missing: true, attached: true }));
  const present = attached
    .filter((a) => !a.missing)
    .map((a) => {
      const d = listed.get(a.path);
      return rowOf(d ?? a, { missing: false, attached: true });
    });
  const rest = docs
    .filter((d) => !attachedPaths.has(d.path))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((d) => rowOf(d, { missing: false, attached: false }));
  return [...missing, ...present, ...rest];
}

/** Case-insensitive path filter. An empty query keeps everything. */
export function filterRows(rows: PickerRow[], q: string): PickerRow[] {
  const needle = q.trim().toLowerCase();
  return needle ? rows.filter((r) => r.path.toLowerCase().includes(needle)) : rows;
}

/**
 * Rows to show. Normally the merged rows filtered locally. When the server filtered the
 * list (`serverFiltered`), its docs are already narrowed to the query, so only the
 * attached rows are matched locally.
 */
export function visibleRows(docs: ProjectDoc[], attached: AttachedDoc[], q: string, serverFiltered: boolean): PickerRow[] {
  if (!serverFiltered) return filterRows(mergeAttached(docs, attached), q);
  const attachedPaths = new Set(attached.map((a) => a.path));
  const keepAttached = filterRows(mergeAttached([], attached), q);
  const fromServer = mergeAttached(docs, []).filter((r) => !attachedPaths.has(r.path));
  return [...keepAttached, ...fromServer];
}

/**
 * Tokens the run would inject: the agent's own docs, then the docs its skills bring in,
 * each path counted once (first occurrence wins). Missing and too-large docs add nothing.
 */
export function effectiveTokens(
  attached: AttachedDoc[],
  inherited: { docs: AttachedDoc[] }[] = [],
): number {
  const seen = new Set<string>();
  let total = 0;
  for (const d of [...attached, ...inherited.flatMap((g) => g.docs)]) {
    if (seen.has(d.path)) continue;
    seen.add(d.path);
    if (!d.missing && !d.too_large) total += d.tokens ?? 0;
  }
  return total;
}

/** Detach when attached, otherwise append at the end of the order. */
export function toggleAttached(paths: string[], path: string): string[] {
  return paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path];
}

/** Paths a 400 save refusal names (`details.paths`), or `[]` for any other error. */
export function offendingPaths(details: unknown): string[] {
  if (typeof details !== "object" || details === null || !("paths" in details)) return [];
  const { paths } = details as { paths: unknown };
  return Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string") : [];
}
