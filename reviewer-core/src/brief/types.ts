import { z } from 'zod';

/**
 * LLM output of the PR brief. Deliberately NO `.max()` / `.min()`: strict
 * `json_schema` support for them varies by provider, so caps are applied in code
 * by `groundBrief()`. Optional refs are `.nullable()` (strict mode wants every
 * key present).
 */
export const BriefModelOutput = z.object({
  summary: z.string().describe('At most 600 characters: what this pull request does and why it matters.'),
  risks: z
    .array(
      z.object({
        kind: z.string().describe('Short category of the risk, e.g. "behaviour change" or "data loss".'),
        title: z.string().describe('One line naming the risk.'),
        explanation: z.string().describe('Why this is a risk and what could go wrong.'),
        severity: z.enum(['high', 'medium', 'low']),
        refs: z
          .array(
            z.object({
              file: z.string().describe('Repo-relative path of a changed file or a file in the blast radius.'),
              line_start: z.number().int().nullable().describe('First line, or null when unknown.'),
              line_end: z.number().int().nullable().describe('Last line, or null when unknown.'),
            }),
          )
          .describe('Places in the code this risk points at.'),
      }),
    )
    .describe('At most 8 risk areas, each citing changed files or blast-radius files.'),
  review_focus: z
    .array(
      z.object({
        file: z.string().describe('Exact path of a changed file.'),
        line: z.number().int().describe('A line inside the listed new-side ranges of that file.'),
        reason: z.string().describe('Why a reviewer should look here first.'),
      }),
    )
    .describe('At most 10 places to look at first.'),
});
export type BriefModelOutput = z.infer<typeof BriefModelOutput>;

export interface BriefIssueInput {
  /** Display ref, e.g. `#12`. */
  ref: string;
  title: string;
  body: string;
}

export interface BriefDocInput {
  path: string;
  content: string;
}

export interface BriefFileInput {
  path: string;
  role?: string;
  additions: number;
  deletions: number;
  /** New-side ranges only, already formatted `+c,d`. Never patch body lines. */
  ranges: string[];
  /** Line numbers of existing findings (integers only, no finding text). */
  findingLines: number[];
}

export interface BriefIntentInput {
  summary: string;
  inScope: string[];
  outOfScope: string[];
  confidence: string;
  mode: string;
  stale: boolean;
  derivedSha: string;
}

export interface BriefBlastInput {
  summary: string;
  symbols: Array<{ name: string; file: string }>;
  callers: Array<{ symbol: string; file: string; line: number }>;
}

/** Everything the brief prompt is built from (all strings are untrusted). */
export interface BriefPromptInput {
  title: string;
  body?: string;
  issues: BriefIssueInput[];
  docs: BriefDocInput[];
  files: BriefFileInput[];
  /** Number of changed files that did not fit the caller's file cap. */
  moreFiles?: number;
  intent?: BriefIntentInput;
  blast?: BriefBlastInput;
}

export type BriefFitInputKind =
  | 'intent'
  | 'blast'
  | 'files'
  | 'hunks'
  | 'finding_lines'
  | 'title'
  | 'body'
  | 'issue'
  | 'doc';

/** Structurally the same as the shared `BriefInput` contract. */
export interface BriefFitInput {
  kind: BriefFitInputKind;
  ref: string;
  tokens: number;
  truncated: boolean;
  dropped: boolean;
}

/** Facts the model output is checked against. */
export interface BriefGroundFacts {
  /** Changed path -> inclusive new-side ranges `[start, end]` (all hunks). */
  changedFiles: Map<string, Array<[number, number]>>;
  /** Files named by the full blast-radius answer. */
  blastFiles: Set<string>;
}

export interface GroundedBriefRef {
  file: string;
  line_start?: number;
  line_end?: number;
}

export interface GroundedBriefRisk {
  kind: string;
  title: string;
  explanation: string;
  severity: 'high' | 'medium' | 'low';
  refs: GroundedBriefRef[];
}

export interface GroundedBriefFocus {
  file: string;
  line: number;
  reason: string;
}

export interface GroundedBrief {
  summary: string;
  risks: GroundedBriefRisk[];
  review_focus: GroundedBriefFocus[];
  dropped: { risks: number; review_focus: number };
}
