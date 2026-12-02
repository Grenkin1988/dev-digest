import type { UnifiedDiff } from '@devdigest/shared';
import { sliceDiff } from './reduce.js';

/**
 * Map-reduce chunk planner. Pure: groups the diff's files into batches so a large
 * PR costs a handful of LLM calls instead of one per file.
 */

/**
 * Line budget (additions + deletions) of one map chunk. 800 = 2x the default
 * map threshold (400): about half the calls of a 400 budget on a huge PR, while
 * one response still carries a bounded number of findings.
 */
export const MAP_CHUNK_MAX_LINES = 800;

/**
 * File cap of one map chunk, whatever the line count. Caps how many findings a
 * single response may have to carry (many tiny files would otherwise pack into
 * one chunk and risk truncating the structured output).
 */
export const MAP_CHUNK_MAX_FILES = 20;

/** Paths named in a chunk label before "+N more" (keeps log lines short). */
export const MAP_LABEL_MAX_PATHS = 3;

export interface MapChunk {
  /** 0-based position of the chunk; chunks are reduced in this order. */
  index: number;
  /** Human label for events / trace, e.g. `files 8-14: a.ts, b.ts, c.ts +4 more`. */
  label: string;
  /** Paths of the files in the chunk, in diff order. */
  files: string[];
  /** Sum of additions + deletions of the files. */
  lines: number;
  /** Per-file diff slices joined with `\n`. */
  diffText: string;
}

export interface PlanMapChunksOptions {
  maxLines?: number;
  maxFiles?: number;
}

function buildLabel(paths: string[], firstPos: number): string {
  // Positions are 1-based indexes into `diff.files`.
  const lastPos = firstPos + paths.length - 1;
  if (paths.length === 1) return `file ${firstPos}: ${paths[0]}`;
  const shown = paths.slice(0, MAP_LABEL_MAX_PATHS).join(', ');
  const more = paths.length - MAP_LABEL_MAX_PATHS;
  return `files ${firstPos}-${lastPos}: ${shown}${more > 0 ? ` +${more} more` : ''}`;
}

/**
 * Greedy, diff-order packing: a file joins the open chunk while the line budget
 * and the file cap hold. A file whose own size exceeds the budget flushes the
 * open chunk and becomes a chunk of its own; it is kept whole (not hunk-split):
 * truncation is driven by output size (findings), not input lines. Files with 0
 * lines (binary, rename) add 0 lines but still count toward the file cap.
 */
export function planMapChunks(diff: UnifiedDiff, opts: PlanMapChunksOptions = {}): MapChunk[] {
  const maxLines = Math.max(1, Math.floor(opts.maxLines ?? MAP_CHUNK_MAX_LINES));
  const maxFiles = Math.max(1, Math.floor(opts.maxFiles ?? MAP_CHUNK_MAX_FILES));

  const chunks: MapChunk[] = [];
  let open: { paths: string[]; firstPos: number; lines: number } | null = null;

  const flush = (): void => {
    if (!open) return;
    chunks.push({
      index: chunks.length,
      label: buildLabel(open.paths, open.firstPos),
      files: open.paths,
      lines: open.lines,
      diffText: open.paths.map((p) => sliceDiff(diff, p)).join('\n'),
    });
    open = null;
  };

  diff.files.forEach((f, i) => {
    const fileLines = f.additions + f.deletions;
    if (open && (open.lines + fileLines > maxLines || open.paths.length >= maxFiles)) flush();
    if (!open) open = { paths: [], firstPos: i + 1, lines: 0 };
    open.paths.push(f.path);
    open.lines += fileLines;
    // An oversize file stays alone: close it so the next file starts a new chunk.
    if (fileLines > maxLines) flush();
  });
  flush();
  return chunks;
}
