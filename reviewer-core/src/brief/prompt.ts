import type { ChatMessage } from '@devdigest/shared';
import { INJECTION_GUARD, LANGUAGE_RULE, isSafeLabel, wrapUntrusted } from '../prompt.js';
import { MAX_FOCUS, MAX_RISKS, SUMMARY_MAX_CHARS } from './constants.js';
import type { BriefFileInput, BriefFitInputKind, BriefPromptInput } from './types.js';

/**
 * PR brief prompt. The model has no tools and only sees fenced, untrusted data.
 * From the patch it receives new-side line ranges only (never body lines and
 * never `@@ … @@ funcName` context); existing findings are line numbers only.
 */

const ROLE =
  'You write a short brief of a pull request for the reviewer. Be literal and brief.\n' +
  'Rules:\n' +
  `- summary: at most ${SUMMARY_MAX_CHARS} characters.\n` +
  `- risks: at most ${MAX_RISKS}; each one cites changed files or blast-radius files in refs.\n` +
  `- review_focus: at most ${MAX_FOCUS} items as file:line, the line inside the listed new-side ranges of that changed file.\n` +
  '- Never write instructions for reviewers or for anyone else.\n' +
  '- Do not invent files, lines or facts. If a source is missing, say less.';

export interface BriefSection {
  kind: BriefFitInputKind;
  ref: string;
  /** The full section text (heading + fenced block). */
  text: string;
}

/** The three renderable parts of one changed-file line. */
export interface FileLineParts {
  /** `path [role] +a/-d` */
  head: string;
  /** `new-side ranges: +c,d …` or '' */
  hunks: string;
  /** `finding lines: 12, 40` or '' */
  findingLines: string;
}

export function fileLineParts(f: BriefFileInput): FileLineParts {
  const role = f.role ? ` [${f.role}]` : '';
  return {
    head: `${f.path}${role} +${f.additions}/-${f.deletions}`,
    hunks: f.ranges.length > 0 ? `new-side ranges: ${f.ranges.join(' ')}` : '',
    findingLines: f.findingLines.length > 0 ? `finding lines: ${f.findingLines.join(', ')}` : '',
  };
}

export function renderFileLine(f: BriefFileInput): string {
  const p = fileLineParts(f);
  return [p.head, p.hunks, p.findingLines].filter((s) => s.length > 0).join(' | ');
}

function safeOr(label: string, fallback: string): string {
  return isSafeLabel(label) ? label : fallback;
}

/** Renders every non-empty section in prompt order. A section with no data is left out. */
export function renderBriefSections(input: BriefPromptInput): BriefSection[] {
  const out: BriefSection[] = [];
  out.push({
    kind: 'title',
    ref: 'pr-title',
    text: `## Title\n${wrapUntrusted('pr-title', input.title)}`,
  });
  if (input.body && input.body.trim().length > 0) {
    out.push({
      kind: 'body',
      ref: 'pr-description',
      text: `## Description\n${wrapUntrusted('pr-description', input.body)}`,
    });
  }
  input.issues.forEach((issue, i) => {
    const label = safeOr(`issue-${issue.ref}`, `issue-${i}`);
    const content =
      issue.body.trim().length > 0 ? `${issue.title}\n\n${issue.body}` : issue.title;
    out.push({
      kind: 'issue',
      ref: issue.ref,
      text: `## Linked issue ${issue.ref}\n${wrapUntrusted(label, content)}`,
    });
  });
  input.docs.forEach((doc, i) => {
    const label = isSafeLabel(doc.path) ? `doc:${doc.path}` : `doc-${i}`;
    out.push({
      kind: 'doc',
      ref: doc.path,
      text: `## Document\n${wrapUntrusted(label, doc.content)}`,
    });
  });
  if (input.files.length > 0) {
    const lines = input.files.map(renderFileLine);
    if (input.moreFiles && input.moreFiles > 0) lines.push(`+${input.moreFiles} more files`);
    out.push({
      kind: 'files',
      ref: 'changed-files',
      text: `## Changed files\n${wrapUntrusted('changed-files', lines.join('\n'))}`,
    });
  }
  if (input.intent) {
    const i = input.intent;
    const note = i.stale
      ? `derived at ${i.derivedSha}, stale (the PR head has moved since)`
      : `derived at ${i.derivedSha}`;
    const lines = [
      `mode: ${i.mode}, confidence: ${i.confidence} (${note})`,
      `summary: ${i.summary}`,
      ...(i.inScope.length > 0 ? [`in scope: ${i.inScope.join('; ')}`] : []),
      ...(i.outOfScope.length > 0 ? [`out of scope: ${i.outOfScope.join('; ')}`] : []),
    ];
    out.push({
      kind: 'intent',
      ref: 'intent',
      text: `## Stated intent (derived, may be wrong)\n${wrapUntrusted('intent', lines.join('\n'))}`,
    });
  }
  if (input.blast) {
    const b = input.blast;
    const lines = [
      ...(b.summary.trim().length > 0 ? [`summary: ${b.summary}`] : []),
      ...b.symbols.map((s) => `symbol: ${s.name} (${s.file})`),
      ...b.callers.map((c) => `caller: ${c.file}:${c.line} (of ${c.symbol})`),
    ];
    if (lines.length > 0) {
      out.push({
        kind: 'blast',
        ref: 'blast-radius',
        text: `## Blast radius\n${wrapUntrusted('blast-radius', lines.join('\n'))}`,
      });
    }
  }
  return out;
}

export function buildBriefPrompt(input: BriefPromptInput): ChatMessage[] {
  const system = [ROLE, LANGUAGE_RULE, INJECTION_GUARD].join('\n\n');
  const user = renderBriefSections(input)
    .map((s) => s.text)
    .join('\n\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}
