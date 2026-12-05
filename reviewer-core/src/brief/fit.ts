import type { ChatMessage } from '@devdigest/shared';
import { buildBriefPrompt, fileLineParts, renderBriefSections } from './prompt.js';
import type { BriefFitInput, BriefPromptInput } from './types.js';

export interface BriefFitResult {
  fits: boolean;
  messages: ChatMessage[];
  tokensEst: number;
  inputs: BriefFitInput[];
}

interface Flags {
  truncated: boolean;
  dropped: boolean;
}

const keyOf = (kind: string, ref: string): string => `${kind}\u0000${ref}`;

/**
 * Cuts the prompt input until the estimate of system + user content fits the
 * budget. Cut order (AC-7): docs (last first), issue bodies (last first), the PR
 * body tail, blast callers (tail), files from the tail with their ranges and
 * finding lines. `fits` is false when it is still over budget afterwards.
 */
export function fitBriefPrompt(
  input: BriefPromptInput,
  budgetTokens: number,
  estimate: (s: string) => number,
): BriefFitResult {
  const cur: BriefPromptInput = {
    ...input,
    issues: input.issues.map((i) => ({ ...i })),
    docs: [...input.docs],
    files: [...input.files],
    ...(input.blast
      ? { blast: { ...input.blast, symbols: [...input.blast.symbols], callers: [...input.blast.callers] } }
      : {}),
  };
  const flags = new Map<string, Flags>();
  const flag = (kind: string, ref: string): Flags => {
    const k = keyOf(kind, ref);
    let f = flags.get(k);
    if (!f) {
      f = { truncated: false, dropped: false };
      flags.set(k, f);
    }
    return f;
  };

  const total = (m: ChatMessage[]): number => estimate(m.map((x) => x.content).join('\n'));
  const over = (): boolean => total(buildBriefPrompt(cur)) > budgetTokens;

  const origSections = renderBriefSections(input);
  const hadRanges = input.files.some((f) => f.ranges.length > 0);
  const hadFindingLines = input.files.some((f) => f.findingLines.length > 0);

  // 1. docs, last first, whole.
  while (over() && cur.docs.length > 0) {
    const doc = cur.docs.pop();
    if (doc) {
      const f = flag('doc', doc.path);
      f.truncated = true;
      f.dropped = true;
    }
  }

  // 2. issue bodies, last issue first. The title stays.
  for (let i = cur.issues.length - 1; i >= 0 && over(); i--) {
    const issue = cur.issues[i];
    if (!issue || issue.body.length === 0) continue;
    issue.body = '';
    const f = flag('issue', issue.ref);
    f.truncated = true;
    if (issue.title.trim().length === 0) {
      f.dropped = true;
      cur.issues.splice(i, 1);
    }
  }

  // 3. PR body tail (binary search for the longest prefix that fits).
  if (over() && cur.body && cur.body.length > 0) {
    const full = cur.body;
    const f = flag('body', 'pr-description');
    f.truncated = true;
    cur.body = '';
    if (over()) {
      f.dropped = true;
    } else {
      let lo = 0;
      let hi = full.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        cur.body = full.slice(0, mid);
        if (over()) hi = mid - 1;
        else lo = mid;
      }
      cur.body = full.slice(0, lo);
      if (lo === 0) f.dropped = true;
    }
  }

  // 4. blast callers from the tail, then symbols.
  if (cur.blast && over()) {
    const f = flag('blast', 'blast-radius');
    while (cur.blast && over()) {
      f.truncated = true;
      if (cur.blast.callers.length > 0) cur.blast.callers.pop();
      else if (cur.blast.symbols.length > 0) cur.blast.symbols.pop();
      if (cur.blast.callers.length === 0 && cur.blast.symbols.length === 0) {
        f.dropped = true;
        delete cur.blast;
      }
    }
  }

  // 5. files from the tail, with their ranges and finding lines.
  if (cur.files.length > 0 && over()) {
    const cut = (kind: 'files' | 'hunks' | 'finding_lines'): void => {
      flag(kind, 'changed-files').truncated = true;
    };
    while (cur.files.length > 0 && over()) {
      cur.files.pop();
      cut('files');
      if (hadRanges) cut('hunks');
      if (hadFindingLines) cut('finding_lines');
    }
    if (cur.files.length === 0) {
      flag('files', 'changed-files').dropped = true;
      if (hadRanges) flag('hunks', 'changed-files').dropped = true;
      if (hadFindingLines) flag('finding_lines', 'changed-files').dropped = true;
    }
  }

  const messages = buildBriefPrompt(cur);
  const tokensEst = total(messages);
  const finalSections = renderBriefSections(cur);

  const inputs: BriefFitInput[] = [];
  const entry = (kind: BriefFitInput['kind'], ref: string, tokens: number): BriefFitInput => {
    const f = flags.get(keyOf(kind, ref));
    return { kind, ref, tokens, truncated: f?.truncated ?? false, dropped: f?.dropped ?? false };
  };
  for (const s of origSections) {
    if (s.kind === 'files') {
      const parts = cur.files.map(fileLineParts);
      const sum = (pick: (p: ReturnType<typeof fileLineParts>) => string): number =>
        parts.reduce((n, p) => n + (pick(p).length > 0 ? estimate(pick(p)) : 0), 0);
      inputs.push(entry('files', s.ref, sum((p) => p.head)));
      if (hadRanges) inputs.push(entry('hunks', s.ref, sum((p) => p.hunks)));
      if (hadFindingLines) inputs.push(entry('finding_lines', s.ref, sum((p) => p.findingLines)));
      continue;
    }
    const still = finalSections.find((x) => x.kind === s.kind && x.ref === s.ref);
    inputs.push(entry(s.kind, s.ref, still ? estimate(still.text) : 0));
  }

  return { fits: tokensEst <= budgetTokens, messages, tokensEst, inputs };
}
