/**
 * Pure helpers for the smart-diff module (no I/O). `classifyFile` is the single
 * path -> role decision and is reusable by other modules (e.g. a pre-prompt filter).
 */
import type { SmartDiff, SmartDiffFile, SmartDiffGroup, SmartDiffRole } from '@devdigest/shared';
import { ROLE_RULES, SMART_DIFF_ROLE_ORDER } from './constants.js';
import type { SmartDiffFinding, SmartDiffPullFile, SmartDiffReview } from './types.js';

/** Backslashes to `/`, leading `./` stripped. */
export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** First matching rule wins (see `ROLE_RULES`); unmatched paths are `core`. */
export function classifyFile(path: string): SmartDiffRole {
  const p = normalizePath(path);
  for (const rule of ROLE_RULES) {
    if (rule.patterns.some((re) => re.test(p))) return rule.role;
  }
  return 'core';
}

/**
 * Non-dismissed findings of each agent's newest `kind='review'` review. Mirrors the
 * client counting rule (`severity-counters/helpers.ts` `latestReviewPerAgent`).
 */
export function latestActiveFindings(reviews: SmartDiffReview[]): SmartDiffFinding[] {
  const byAgent = new Map<string, SmartDiffReview>();
  for (const r of reviews) {
    if (r.kind !== 'review') continue;
    const key = r.agent_id ?? r.agent_name ?? r.id;
    const prev = byAgent.get(key);
    if (!prev || Date.parse(r.created_at) > Date.parse(prev.created_at)) byAgent.set(key, r);
  }
  return [...byAgent.values()].flatMap((r) => r.findings).filter((f) => !f.dismissed_at);
}

/** Groups files by role in display order; empty groups omitted, input order kept inside a group. */
export function buildSmartDiff(files: SmartDiffPullFile[], findings: SmartDiffFinding[]): SmartDiff {
  const linesByPath = new Map<string, Set<number>>();
  for (const f of findings) {
    const key = normalizePath(f.file);
    const set = linesByPath.get(key) ?? new Set<number>();
    set.add(f.start_line);
    linesByPath.set(key, set);
  }

  const byRole = new Map<SmartDiffRole, SmartDiffFile[]>();
  let totalLines = 0;
  for (const file of files) {
    totalLines += file.additions + file.deletions;
    const role = classifyFile(file.path);
    const lines = linesByPath.get(normalizePath(file.path));
    const entry: SmartDiffFile = {
      path: file.path,
      additions: file.additions,
      deletions: file.deletions,
      finding_lines: lines ? [...lines].sort((a, b) => a - b) : [],
    };
    byRole.set(role, [...(byRole.get(role) ?? []), entry]);
  }

  const groups: SmartDiffGroup[] = [];
  for (const role of SMART_DIFF_ROLE_ORDER) {
    const roleFiles = byRole.get(role);
    if (roleFiles && roleFiles.length > 0) groups.push({ role, files: roleFiles });
  }

  return {
    groups,
    split_suggestion: { too_big: false, total_lines: totalLines, proposed_splits: [] },
  };
}
