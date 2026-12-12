import type {
  EvalCaseDto,
  EvalCaseMeta,
  EvalCaseResultDto,
  EvalCaseStatus,
  EvalDroppedFinding,
  EvalExpectationItem,
  EvalMatchPair,
  EvalResultFinding,
  EvalRunScope,
  EvalRunStatus,
  EvalSkillVersion,
  EvalSuiteOwnerKind,
  EvalSuiteRun,
  EvalSuiteRunDetail,
  Finding,
  UnifiedDiff,
} from '@devdigest/shared';
import { groundFindings } from '@devdigest/reviewer-core';
import { CASE_NAME_MAX, DRAFT_FALLBACK_NAME, INTERRUPT_AFTER_MS } from './constants.js';

/**
 * Pure eval rules (SPEC-03): matching, scoring, metrics, status, interrupt check, patch
 * wrapping and citability. No I/O and no clock: `now` is always passed in.
 */

/** The location of a finding the engine kept. */
export interface FindingSpan {
  file: string;
  start_line: number;
  end_line: number;
}

export type NormalisedItem = EvalExpectationItem & { end_line: number };

/** A missing `end_line` takes `start_line`; a reversed range is swapped. */
export function normaliseItem(item: EvalExpectationItem): NormalisedItem {
  const end = item.end_line ?? item.start_line;
  return item.start_line <= end
    ? { ...item, end_line: end }
    : { ...item, start_line: end, end_line: item.start_line };
}

function intersects(item: NormalisedItem, f: FindingSpan): boolean {
  const lo = Math.min(f.start_line, f.end_line);
  const hi = Math.max(f.start_line, f.end_line);
  return item.file === f.file && item.start_line <= hi && lo <= item.end_line;
}

/**
 * One-to-one matching: items are visited in order and each takes the earliest still-free
 * finding on the same file with an intersecting closed range.
 */
export function matchCase(items: EvalExpectationItem[], kept: FindingSpan[]): EvalMatchPair[] {
  const taken = new Set<number>();
  const pairs: EvalMatchPair[] = [];
  items.forEach((raw, itemIndex) => {
    const item = normaliseItem(raw);
    const findingIndex = kept.findIndex((f, i) => !taken.has(i) && intersects(item, f));
    if (findingIndex >= 0) {
      taken.add(findingIndex);
      pairs.push({ item_index: itemIndex, finding_index: findingIndex });
    }
  });
  return pairs;
}

export interface CaseScore {
  status: 'passed' | 'failed';
  matches: EvalMatchPair[];
  mustFindTotal: number;
  mustFindMatched: number;
  /** Number of kept findings. */
  kept: number;
  /** Number of findings grounding dropped. */
  dropped: number;
}

/**
 * Score one case mechanically. Pass = every `must_find` matched AND no kept finding hit a
 * `must_not_flag` item; an empty expectation list passes iff nothing was kept.
 */
export function scoreCase(items: EvalExpectationItem[], kept: FindingSpan[], dropped: number): CaseScore {
  const matches = matchCase(items, kept);
  const kindOf = (itemIndex: number) => items[itemIndex]?.kind;
  const mustFindTotal = items.filter((i) => i.kind === 'must_find').length;
  const mustFindMatched = matches.filter((m) => kindOf(m.item_index) === 'must_find').length;
  const forbiddenHits = matches.filter((m) => kindOf(m.item_index) === 'must_not_flag').length;
  const passed =
    items.length === 0
      ? kept.length === 0
      : mustFindMatched === mustFindTotal && forbiddenHits === 0;
  return {
    status: passed ? 'passed' : 'failed',
    matches,
    mustFindTotal,
    mustFindMatched,
    kept: kept.length,
    dropped,
  };
}

/** What `aggregateRun` needs from a stored case result. */
export interface CaseOutcome {
  status: EvalCaseStatus;
  mustFindTotal: number;
  mustFindMatched: number;
  kept: number;
  dropped: number;
  costUsd: number | null;
  durationMs: number;
}

export interface RunAggregate {
  recall: number | null;
  precision: number | null;
  citationAccuracy: number | null;
  invalidCitations: number;
  passed: number;
  scored: number;
  /** `null` when the cost of any case (errored ones included) is unknown (AC-25). */
  costUsd: number | null;
  durationMs: number;
}

/** Micro-averaged metrics over the scored (non-error) cases. */
export function aggregateRun(results: CaseOutcome[]): RunAggregate {
  const scoredCases = results.filter((r) => r.status !== 'error');
  const sum = (pick: (r: CaseOutcome) => number) => scoredCases.reduce((n, r) => n + pick(r), 0);
  const mustFind = sum((r) => r.mustFindTotal);
  const matched = sum((r) => r.mustFindMatched);
  const kept = sum((r) => r.kept);
  const dropped = sum((r) => r.dropped);
  const anyUnknownCost = results.some((r) => r.costUsd === null);
  return {
    recall: mustFind === 0 ? null : matched / mustFind,
    precision: kept === 0 ? null : matched / kept,
    citationAccuracy: kept + dropped === 0 ? null : kept / (kept + dropped),
    invalidCitations: dropped,
    passed: scoredCases.filter((r) => r.status === 'passed').length,
    scored: scoredCases.length,
    costUsd: anyUnknownCost ? null : results.reduce((n, r) => n + (r.costUsd ?? 0), 0),
    durationMs: results.reduce((n, r) => n + r.durationMs, 0),
  };
}

/** done = nothing errored; partial = some scored, some errored; failed = nothing scored. */
export function runStatus(scored: number, errored: number): Extract<EvalRunStatus, 'done' | 'partial' | 'failed'> {
  if (scored === 0) return 'failed';
  return errored === 0 ? 'done' : 'partial';
}

/** The creation time before which a still-active run counts as interrupted. */
export function interruptCutoff(now: Date): Date {
  return new Date(now.getTime() - INTERRUPT_AFTER_MS);
}

/** True when a run created at `createdAt` has been active for more than the limit. */
export function isInterrupted(createdAt: Date, now: Date): boolean {
  return createdAt.getTime() < interruptCutoff(now).getTime();
}

/**
 * Git headers around a bare `pr_files.patch`: the minimal parser drops a file section
 * that has no `diff --git` line. An already complete diff passes through untouched.
 */
export function wrapFilePatch(path: string, patch: string): string {
  if (patch.startsWith('diff --git')) return patch;
  const body = patch.endsWith('\n') ? patch : `${patch}\n`;
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${body}`;
}

/** An expectation item as a pseudo-finding, so grounding can judge its citability. */
function pseudoFinding(item: EvalExpectationItem, id: string): Finding {
  const n = normaliseItem(item);
  return {
    id,
    severity: 'SUGGESTION',
    category: 'bug',
    title: n.title ?? '',
    file: n.file,
    start_line: n.start_line,
    end_line: n.end_line,
    rationale: '',
    confidence: 1,
  };
}

export interface UncitableItem {
  index: number;
  reason: string;
}

/** Items grounding would drop from the case diff (AC-7), with grounding's own reason. */
export function uncitableItems(items: EvalExpectationItem[], diff: UnifiedDiff): UncitableItem[] {
  const { dropped } = groundFindings(
    items.map((item, i) => pseudoFinding(item, String(i))),
    diff,
  );
  return dropped.map((d) => ({ index: Number(d.finding.id), reason: d.reason }));
}

/** Does the diff have a hunk covering the lines of `file`? (AC-6) */
export function coversFinding(diff: UnifiedDiff, file: string, start: number, end: number): boolean {
  const item: EvalExpectationItem = { kind: 'must_find', file, start_line: start, end_line: end };
  return uncitableItems([item], diff).length === 0;
}

/** PR title and body as the one fenced description input; `undefined` when both are empty. */
export function prDescriptionOf(meta: { title?: string | undefined; body?: string | undefined }): string | undefined {
  const text = `${meta.title ?? ''}\n\n${meta.body ?? ''}`.trim();
  return text.length > 0 ? text : undefined;
}

export interface SnapshotSkill {
  id: string;
  version: number;
  name: string;
  description: string;
  body: string;
}

/** Exactly the fields a run freezes about a skill. */
export function toSnapshotSkill(skill: SnapshotSkill): SnapshotSkill {
  return {
    id: skill.id,
    version: skill.version,
    name: skill.name,
    description: skill.description,
    body: skill.body,
  };
}

/** The stored shape of a finding on a case result (display fields only). */
export function toResultFinding(f: Finding): EvalResultFinding {
  return {
    file: f.file,
    start_line: f.start_line,
    end_line: f.end_line,
    severity: f.severity,
    category: f.category,
    title: f.title,
    rationale: f.rationale,
  };
}

// ---- row → DTO mappers (structural row types: domain code never imports db/*) ----

export interface CaseRowLike {
  id: string;
  ownerKind: EvalSuiteOwnerKind;
  ownerId: string;
  name: string;
  inputDiff: string | null;
  inputMeta: EvalCaseMeta | null;
  expectedOutput: EvalExpectationItem[] | null;
  notes: string | null;
  sourceFindingId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toCaseDto(row: CaseRowLike): EvalCaseDto {
  return {
    id: row.id,
    owner_kind: row.ownerKind,
    owner_id: row.ownerId,
    name: row.name,
    input_diff: row.inputDiff ?? '',
    input_meta: row.inputMeta ?? {},
    expected_output: row.expectedOutput ?? [],
    notes: row.notes,
    source_finding_id: row.sourceFindingId,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export interface RunRowLike {
  id: string;
  ownerKind: EvalSuiteOwnerKind;
  ownerId: string;
  scope: EvalRunScope;
  status: EvalRunStatus;
  progressDone: number;
  progressTotal: number;
  datasetVersion: number;
  agentVersion: number;
  skillVersions: EvalSkillVersion[];
  provider: string;
  model: string;
  strategy: string;
  snapshot: { systemPrompt: string; hostAgentId?: string | undefined };
  recall: number | null;
  precision: number | null;
  citationAccuracy: number | null;
  invalidCitations: number;
  passed: number;
  scored: number;
  costUsd: number | null;
  durationMs: number;
  error: string | null;
  createdAt: Date;
}

export function toRunDto(row: RunRowLike): EvalSuiteRun {
  return {
    id: row.id,
    owner_kind: row.ownerKind,
    owner_id: row.ownerId,
    scope: row.scope,
    status: row.status,
    progress: { done: row.progressDone, total: row.progressTotal },
    dataset_version: row.datasetVersion,
    agent_version: row.agentVersion,
    skill_versions: row.skillVersions,
    provider: row.provider,
    model: row.model,
    strategy: row.strategy,
    recall: row.recall,
    precision: row.precision,
    citation_accuracy: row.citationAccuracy,
    invalid_citations: row.invalidCitations,
    passed: row.passed,
    scored: row.scored,
    cost_usd: row.costUsd,
    duration_ms: row.durationMs,
    ran_at: row.createdAt.toISOString(),
    error: row.error,
    host_agent_id: row.snapshot.hostAgentId ?? null,
  };
}

export interface ResultRowLike {
  caseId: string | null;
  position: number;
  caseName: string;
  expectation: EvalExpectationItem[];
  status: EvalCaseStatus;
  kept: EvalResultFinding[];
  dropped: EvalDroppedFinding[];
  matches: EvalMatchPair[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  durationMs: number;
  error: string | null;
}

export function toResultDto(row: ResultRowLike): EvalCaseResultDto {
  return {
    case_id: row.caseId,
    position: row.position,
    case_name: row.caseName,
    expectation: row.expectation,
    status: row.status,
    kept: row.kept,
    dropped: row.dropped,
    matches: row.matches,
    tokens_in: row.tokensIn,
    tokens_out: row.tokensOut,
    cost_usd: row.costUsd,
    duration_ms: row.durationMs,
    error: row.error,
  };
}

export function toRunDetailDto(row: RunRowLike, results: ResultRowLike[]): EvalSuiteRunDetail {
  return { ...toRunDto(row), system_prompt: row.snapshot.systemPrompt, case_results: results.map(toResultDto) };
}

/** Zod issues as `{ "path.to.field": [message, ...] }` for a 400 `details.fields`. */
export function issueFields(issues: { path: (string | number)[]; message: string }[]): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_';
    (fields[key] ??= []).push(issue.message);
  }
  return fields;
}

/** A case name built from a finding title, within the contract limit. */
export function draftName(title: string): string {
  const name = title.trim().slice(0, CASE_NAME_MAX).trim();
  return name.length > 0 ? name : DRAFT_FALLBACK_NAME;
}
