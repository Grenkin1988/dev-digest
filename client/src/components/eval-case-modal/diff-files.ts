/* Pure diff reading for the case modal: the files of a unified diff (Files tab) and the
   client check that every expectation item is citable in that diff (SPEC-03 AC-7).
   The parse and the rule mirror what the server uses, so Save is disabled for exactly the
   items the server would reject:
   - parser: `server/src/adapters/git/diff-parser.ts` (parseUnifiedDiff);
   - rule: `reviewer-core/src/grounding.ts` (buildLineIndex + groundFindings) as applied by
     `server/src/modules/eval/helpers.ts` (uncitableItems). The server's 400 stays final.
   Diff text is untrusted: it is only ever read as a string, never rendered as markup. */
import type { EvalExpectationItem } from "@devdigest/shared";

export interface DiffFile {
  path: string;
  additions: number;
  deletions: number;
  /** New-side line numbers covered by the file's hunks. */
  lines: Set<number>;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** The files of a unified diff, with additions, deletions and the new-side lines their hunks cover. */
export function parseDiffFiles(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let inHunk = false;
  let cursor = 0;

  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git")) {
      if (current) files.push(current);
      current = { path: "", additions: 0, deletions: 0, lines: new Set() };
      inHunk = false;
      continue;
    }
    if (line.startsWith("+++ ")) {
      current ??= { path: "", additions: 0, deletions: 0, lines: new Set() };
      const p = line.slice(4).replace(/^b\//, "").trim();
      current.path = p === "/dev/null" ? current.path : p;
      continue;
    }
    if (line.startsWith("--- ")) continue;
    const hh = HUNK_HEADER.exec(line);
    if (hh) {
      inHunk = true;
      cursor = Number(hh[3]);
      continue;
    }
    if (!current || !inHunk) continue;
    if (line.startsWith("+") && !line.startsWith("+++")) {
      current.additions += 1;
      current.lines.add(cursor++);
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      current.deletions += 1;
    } else {
      // Context line (the server also counts the empty tail after the last newline).
      current.lines.add(cursor++);
    }
  }
  if (current) files.push(current);
  return files.filter((f) => f.path !== "");
}

export interface UncitableItem {
  /** Zero-based position in the expectation array. */
  index: number;
  kind: "file" | "range";
  file: string;
  /** The normalised range (a missing end is the start; a reversed range is swapped). */
  start: number;
  end: number;
}

/**
 * The items grounding would drop from the case diff: the file is not in the diff, or the
 * item's range intersects none of that file's new-side lines.
 */
export function uncitableItems(items: readonly EvalExpectationItem[], files: readonly DiffFile[]): UncitableItem[] {
  const byPath = new Map(files.map((f) => [f.path, f.lines]));
  const out: UncitableItem[] = [];
  items.forEach((item, index) => {
    const end = item.end_line ?? item.start_line;
    const start = Math.min(item.start_line, end);
    const hi = Math.max(item.start_line, end);
    const lines = byPath.get(item.file);
    if (!lines) {
      out.push({ index, kind: "file", file: item.file, start, end: hi });
      return;
    }
    // Walk the file's covered lines, not the range: a typed range can be arbitrarily wide.
    for (const n of lines) {
      if (n >= start && n <= hi) return;
    }
    out.push({ index, kind: "range", file: item.file, start, end: hi });
  });
  return out;
}
