import { MAX_FOCUS, MAX_RISKS, SUMMARY_MAX_CHARS } from './constants.js';
import type {
  BriefGroundFacts,
  BriefModelOutput,
  GroundedBrief,
  GroundedBriefFocus,
  GroundedBriefRef,
  GroundedBriefRisk,
} from './types.js';

/** Thrown when the model output cannot become a brief (e.g. an empty summary). */
export class BriefOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BriefOutputError';
  }
}

function lineInRanges(line: number, ranges: Array<[number, number]> | undefined): boolean {
  if (!ranges) return false;
  return ranges.some(([start, end]) => line >= start && line <= end);
}

function normalizeRef(
  ref: BriefModelOutput['risks'][number]['refs'][number],
): GroundedBriefRef {
  const start = ref.line_start;
  const end = ref.line_end;
  // Q25: an invalid range drops the range and keeps the file.
  // (also covers a `line_end` without a `line_start`).
  if (start === null || start < 1) return { file: ref.file };
  if (end === null) return { file: ref.file, line_start: start };
  if (end < start) return { file: ref.file };
  return { file: ref.file, line_start: start, line_end: end };
}

/**
 * Mechanical gate for the brief: keeps only what the diff and the blast map can
 * back up, applies the caps, and counts what it dropped (validation + cap drops).
 */
export function groundBrief(output: BriefModelOutput, facts: BriefGroundFacts): GroundedBrief {
  const summary = output.summary.trim();
  if (summary.length === 0) throw new BriefOutputError('Brief summary is empty');

  const focusValid: GroundedBriefFocus[] = output.review_focus
    .filter((f) => lineInRanges(f.line, facts.changedFiles.get(f.file)))
    .map((f) => ({ file: f.file, line: f.line, reason: f.reason }));
  const review_focus = focusValid.slice(0, MAX_FOCUS);

  const risksValid: GroundedBriefRisk[] = [];
  for (const risk of output.risks) {
    const refs = risk.refs
      .filter((r) => facts.changedFiles.has(r.file) || facts.blastFiles.has(r.file))
      .map(normalizeRef);
    if (refs.length === 0) continue;
    risksValid.push({
      kind: risk.kind,
      title: risk.title,
      explanation: risk.explanation,
      severity: risk.severity,
      refs,
    });
  }
  const risks = risksValid.slice(0, MAX_RISKS);

  return {
    summary: summary.slice(0, SUMMARY_MAX_CHARS),
    risks,
    review_focus,
    dropped: {
      risks: output.risks.length - risks.length,
      review_focus: output.review_focus.length - review_focus.length,
    },
  };
}
