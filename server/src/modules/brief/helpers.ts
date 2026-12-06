import type {
  BriefInput,
  BriefMissing,
  BriefMissingReason,
  MissingContext,
  PrFile,
  PrIntentRecord,
  SmartDiff,
} from '@devdigest/shared';
import type { BriefBlastInput, BriefFileInput, BriefIntentInput } from '@devdigest/reviewer-core';
import { HUNKS_BLOCK_MAX_CHARS, MAX_FILES, MAX_HUNKS_PER_FILE } from '../_shared/constants.js';
import { isStale } from '../_shared/helpers.js';
import { BRIEF_FEATURE } from './constants.js';

/**
 * Pure helpers of the brief module (domain ring): no I/O, no clock, no env.
 * Nothing here returns patch bodies, issue/doc text or model text in a form
 * meant for logs (`briefLogFields` sees only ids, numbers, kinds and refs).
 */

// ---- new-side hunk ranges ----------------------------------------------------

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

interface Hunk {
  start: number;
  count: number;
}

/** Every hunk header of a patch: `+c` alone means a count of 1. */
function parseHunks(patch: string | null | undefined): Hunk[] {
  if (!patch) return [];
  const out: Hunk[] = [];
  for (const line of patch.split(/\r?\n/)) {
    const m = HUNK_HEADER.exec(line);
    if (!m) continue;
    out.push({ start: Number(m[1]), count: m[2] === undefined ? 1 : Number(m[2]) });
  }
  return out;
}

/**
 * Inclusive new-side ranges of ALL hunks, used to validate model lines (AC-9).
 * A count of 0 (pure deletion) is an empty range and is skipped; a file without
 * a patch has no valid lines.
 */
export function newSideRanges(patch: string | null | undefined): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const h of parseHunks(patch)) {
    if (h.count <= 0) continue;
    out.push([h.start, h.start + h.count - 1]);
  }
  return out;
}

/**
 * `+c,d` strings for the prompt, aligned with the input order: at most
 * MAX_HUNKS_PER_FILE per file and HUNKS_BLOCK_MAX_CHARS in total. Never body lines.
 */
export function formatRanges(patches: ReadonlyArray<string | null | undefined>): string[][] {
  let budget = HUNKS_BLOCK_MAX_CHARS;
  return patches.map((patch) => {
    const out: string[] = [];
    for (const h of parseHunks(patch)) {
      if (h.count <= 0) continue;
      if (out.length >= MAX_HUNKS_PER_FILE) break;
      const text = `+${h.start},${h.count}`;
      if (budget - text.length < 0) break;
      budget -= text.length;
      out.push(text);
    }
    return out;
  });
}

/** Path -> inclusive new-side ranges over all files of the PR. */
export function changedFileRanges(files: readonly PrFile[]): Map<string, Array<[number, number]>> {
  return new Map(files.map((f) => [f.path, newSideRanges(f.patch)]));
}

// ---- files for the prompt ----------------------------------------------------

export interface PreparedBriefFiles {
  files: BriefFileInput[];
  /** Files beyond MAX_FILES. */
  moreFiles: number;
}

/**
 * Biggest changes first (then path), capped at MAX_FILES, with the smart-diff
 * role and finding lines (integers only) merged in when available.
 */
export function prepareBriefFiles(
  detailFiles: readonly PrFile[],
  smartDiff?: SmartDiff,
): PreparedBriefFiles {
  const meta = new Map<string, { role: string; findingLines: number[] }>();
  for (const g of smartDiff?.groups ?? []) {
    for (const f of g.files) meta.set(f.path, { role: g.role, findingLines: f.finding_lines });
  }
  const sorted = [...detailFiles].sort(
    (a, b) => b.additions + b.deletions - (a.additions + a.deletions) || a.path.localeCompare(b.path),
  );
  const shown = sorted.slice(0, MAX_FILES);
  const ranges = formatRanges(shown.map((f) => f.patch));
  const files = shown.map((f, i): BriefFileInput => {
    const m = meta.get(f.path);
    return {
      path: f.path,
      ...(m ? { role: m.role } : {}),
      additions: f.additions,
      deletions: f.deletions,
      ranges: ranges[i] ?? [],
      findingLines: m ? [...m.findingLines] : [],
    };
  });
  return { files, moreFiles: Math.max(0, sorted.length - shown.length) };
}

// ---- blast radius ------------------------------------------------------------

/** Structural subset of the blast answer the brief reads (no blast-module import). */
export interface BriefBlastFacts {
  degraded: boolean;
  reason: BriefMissingReason | null;
  summary: string;
  changed_symbols: Array<{ name: string; file: string }>;
  downstream: Array<{ symbol: string; callers: Array<{ name: string; file: string; line: number }> }>;
}

/** Callers capped per symbol and in total (Q24); symbols are kept whole. */
export function capBlastCallers(
  blast: BriefBlastFacts,
  maxTotal: number,
  maxPerSymbol: number,
): BriefBlastInput {
  const callers: BriefBlastInput['callers'] = [];
  for (const d of blast.downstream) {
    for (const c of d.callers.slice(0, maxPerSymbol)) {
      if (callers.length >= maxTotal) break;
      callers.push({ symbol: d.symbol, file: c.file, line: c.line });
    }
  }
  return {
    summary: blast.summary,
    symbols: blast.changed_symbols.map((s) => ({ name: s.name, file: s.file })),
    callers,
  };
}

/** Symbol files plus caller files of the FULL answer (before any cap or cut; SI4). */
export function blastFileSet(blast: BriefBlastFacts): Set<string> {
  const files = new Set<string>();
  for (const s of blast.changed_symbols) files.add(s.file);
  for (const d of blast.downstream) for (const c of d.callers) files.add(c.file);
  return files;
}

// ---- missing / inputs --------------------------------------------------------

/** Only issue refs (`#12`, `owner/repo#12`) are kept from `extractReferences.missing` (SI3). */
export function issueMissing(missing: readonly MissingContext[]): BriefMissing[] {
  return missing
    .filter((m) => /#\d+$/.test(m.ref))
    .map((m): BriefMissing => ({ input: 'issue', ref: m.ref, reason: m.reason }));
}

export function renderIntentInput(record: PrIntentRecord, headSha: string): BriefIntentInput {
  return {
    summary: record.intent,
    inScope: record.in_scope,
    outOfScope: record.out_of_scope,
    confidence: record.confidence ?? 'low',
    mode: record.mode ?? 'author_description',
    stale: isStale(record.head_sha, headSha),
    derivedSha: record.head_sha ?? '',
  };
}

/** The fit result's inputs as the stored contract shape (kind, ref, size, flags; never content). */
export function toBriefInputs(
  inputs: ReadonlyArray<{ kind: BriefInput['kind']; ref: string; tokens: number; truncated: boolean; dropped: boolean }>,
): BriefInput[] {
  return inputs.map((i) => ({
    kind: i.kind,
    ref: i.ref,
    tokens: i.tokens,
    truncated: i.truncated,
    dropped: i.dropped,
  }));
}

// ---- log ---------------------------------------------------------------------

export interface BriefLogInput {
  prId: string;
  headSha: string;
  provider: string;
  model: string;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  tokensEst: number;
  inputs: readonly BriefInput[];
  missing: readonly BriefMissing[];
  dropped: { risks: number; review_focus: number };
  attempts: number;
  durationMs: number;
}

/** Structured log fields: ids, sha, numbers, input kinds/refs/flags. Never PR, issue, doc or model text. */
export function briefLogFields(i: BriefLogInput): Record<string, unknown> {
  return {
    prId: i.prId,
    feature: BRIEF_FEATURE,
    headSha: i.headSha,
    provider: i.provider,
    model: i.model,
    tokensEst: i.tokensEst,
    tokensIn: i.tokensIn,
    tokensOut: i.tokensOut,
    costUsd: i.costUsd,
    inputs: i.inputs.map((x) => ({
      kind: x.kind,
      ref: x.ref,
      tokens: x.tokens,
      truncated: x.truncated,
      dropped: x.dropped,
    })),
    missing: i.missing.map((m) => ({ input: m.input, ref: m.ref, reason: m.reason })),
    dropped: i.dropped,
    attempts: i.attempts,
    durationMs: i.durationMs,
  };
}
