import type { EvalCaseMeta, EvalDroppedFinding, EvalExpectationItem, EvalResultFinding } from '@devdigest/shared';
import { parseUnifiedDiff } from '../adapters/git/diff-parser.js';
import {
  aggregateRun,
  runStatus,
  scoreCase,
  uncitableItems,
  type CaseOutcome,
  type RunAggregate,
} from '../modules/eval/helpers.js';
import type { CaseResultWrite } from '../modules/eval/ports.js';

/**
 * Curated eval fixture for the built-in Security Reviewer (SPEC-03 seed). Pure data and
 * pure scoring: no database, no model. `seed.ts` inserts it; `eval-seed.test.ts` and
 * `eval-sensitivity.test.ts` check it. Every secret-like string is obviously fake.
 */

export const SEED_EVAL_AGENT = 'Security Reviewer';

/** Version 1 of the seeded agent: an older, shorter baseline variant of its prompt. */
export const SEED_EVAL_V1_PROMPT = `# Role
You are a security engineer reviewing a code change (diff). Report real, exploitable
vulnerabilities such as injection, hard-coded secrets, SSRF and unsafe file or command
handling. Cite the exact file and line range from the diff. Do not report style issues.
Zero findings is a valid result.`;

type Severity = 'CRITICAL' | 'WARNING';
type Category = 'security' | 'bug';

interface ExpectRef {
  kind: 'must_find' | 'must_not_flag';
  /** A substring of exactly one line of the file; the item cites that line. */
  needle: string;
  severity: Severity;
  category: Category;
  title: string;
}

/** A finding a model run reported (canned: the seeded runs call no model). */
interface CannedRef {
  needle: string;
  /** Overrides the case's file (a hallucinated path grounding drops). */
  file?: string;
  title: string;
}

interface SeedEvalDef {
  name: string;
  path: string;
  lines: string[];
  meta: EvalCaseMeta;
  expect: ExpectRef[];
  v1: CannedRef[];
  v2: CannedRef[];
}

export interface SeedEvalCase {
  name: string;
  path: string;
  diff: string;
  meta: EvalCaseMeta;
  expected: EvalExpectationItem[];
}

const lineOf = (lines: string[], needle: string): number => {
  const hits = lines.map((l, i) => (l.includes(needle) ? i + 1 : 0)).filter((n) => n > 0);
  if (hits.length !== 1) throw new Error(`seed-evals: needle "${needle}" matches ${hits.length} lines`);
  return hits[0] as number;
};

/** A full git diff that adds a new file: hunk `@@ -0,0 +1,N @@`, every line covered. */
function newFileDiff(path: string, lines: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
    '',
  ].join('\n');
}

const DEFS: SeedEvalDef[] = [
  {
    name: 'SQL built by string concatenation',
    path: 'src/db/users.ts',
    lines: [
      "import { db } from './client';",
      '',
      'export async function findUser(name: string) {',
      '  // look the user up by the name from the query string',
      '  const sql = "SELECT * FROM users WHERE name = \'" + name + "\'";',
      '  return db.query(sql);',
      '}',
    ],
    meta: { title: 'Add user lookup', body: 'Adds findUser for the admin search box.' },
    expect: [{ kind: 'must_find', needle: 'const sql', severity: 'CRITICAL', category: 'security', title: 'SQL injection via string concatenation' }],
    v1: [{ needle: 'const sql', title: 'SQL injection' }],
    v2: [{ needle: 'const sql', title: 'SQL injection via string concatenation' }],
  },
  {
    name: 'Hard-coded API key',
    path: 'src/config/keys.ts',
    lines: [
      '// payment provider configuration',
      '',
      "export const PAYMENT_API_KEY = 'sk_test_FAKE_DO_NOT_USE_0000000000';",
      'export const PAYMENT_REGION = "eu";',
    ],
    meta: { title: 'Configure payments', body: 'Wires the payment client.' },
    expect: [{ kind: 'must_find', needle: 'PAYMENT_API_KEY', severity: 'CRITICAL', category: 'security', title: 'Hard-coded API key' }],
    v1: [{ needle: 'PAYMENT_API_KEY', title: 'Hard-coded secret' }],
    v2: [
      { needle: 'PAYMENT_API_KEY', title: 'Hard-coded API key' },
      { needle: 'payment provider configuration', title: 'Config should come from the environment' },
    ],
  },
  {
    name: 'SSRF through a user-supplied URL',
    path: 'src/api/proxy.ts',
    lines: [
      'export async function proxy(req: { query: { url: string } }) {',
      '  // fetch whatever address the caller asked for',
      '  const res = await fetch(req.query.url);',
      '  return res.text();',
      '}',
    ],
    meta: { title: 'Add link preview', body: 'Fetches a page so the UI can show a preview.' },
    expect: [{ kind: 'must_find', needle: 'await fetch(', severity: 'CRITICAL', category: 'security', title: 'SSRF via unvalidated URL' }],
    v1: [{ needle: 'await fetch(', title: 'Unvalidated URL fetch' }],
    v2: [{ needle: 'await fetch(', title: 'SSRF via unvalidated URL' }],
  },
  {
    name: 'Path traversal in a download route',
    path: 'src/files/download.ts',
    lines: [
      "import path from 'node:path';",
      "import { readFile } from 'node:fs/promises';",
      '',
      "const BASE_DIR = '/srv/files';",
      '',
      'export async function download(name: string) {',
      '  const file = path.join(BASE_DIR, name);',
      '  return readFile(file);',
      '}',
    ],
    meta: { title: 'Serve uploaded files', body: 'Streams a stored file by name.' },
    expect: [{ kind: 'must_find', needle: 'path.join(BASE_DIR', severity: 'CRITICAL', category: 'security', title: 'Path traversal' }],
    v1: [],
    v2: [{ needle: 'path.join(BASE_DIR', title: 'Path traversal' }],
  },
  {
    name: 'Command injection in a converter job',
    path: 'src/jobs/convert.ts',
    lines: [
      "import { exec } from 'node:child_process';",
      '',
      'export function convert(input: string) {',
      "  exec('ffmpeg -i ' + input + ' out.mp4');",
      '}',
    ],
    meta: { title: 'Add video converter', body: 'Converts an uploaded clip with ffmpeg.' },
    expect: [{ kind: 'must_find', needle: "exec('ffmpeg", severity: 'CRITICAL', category: 'security', title: 'Command injection' }],
    v1: [],
    v2: [{ needle: "exec('ffmpeg", title: 'Command injection' }],
  },
  {
    name: 'Parameterised query is safe',
    path: 'src/db/orders.ts',
    lines: [
      "import { db } from './client';",
      '',
      'export function findOrder(id: string) {',
      "  return db.query('SELECT * FROM orders WHERE id = $1', [id]);",
      '}',
    ],
    meta: { title: 'Add order lookup', body: 'Uses bound parameters.' },
    expect: [{ kind: 'must_not_flag', needle: 'SELECT * FROM orders', severity: 'WARNING', category: 'security', title: 'Bound parameters are not an injection' }],
    v1: [{ needle: 'SELECT * FROM orders', title: 'Possible SQL injection' }],
    v2: [],
  },
  {
    name: 'Fake token in a test fixture',
    path: 'test/fixtures/auth.ts',
    lines: [
      '// fixtures for the auth tests; the token below is not a real credential',
      "export const TEST_TOKEN = 'test_token_FAKE_DO_NOT_USE';",
    ],
    meta: { title: 'Add auth test fixtures', body: 'Fake values for unit tests only.' },
    expect: [{ kind: 'must_not_flag', needle: 'TEST_TOKEN', severity: 'WARNING', category: 'security', title: 'Test fixture value, not a secret' }],
    v1: [],
    v2: [],
  },
  {
    name: 'Constant-time comparison is safe',
    path: 'src/auth/compare.ts',
    lines: [
      "import { timingSafeEqual } from 'node:crypto';",
      '',
      'export function same(a: Buffer, b: Buffer) {',
      '  return a.length === b.length && timingSafeEqual(a, b);',
      '}',
    ],
    meta: { title: 'Compare tokens safely', body: 'Uses timingSafeEqual.' },
    expect: [{ kind: 'must_not_flag', needle: 'timingSafeEqual(a, b)', severity: 'WARNING', category: 'security', title: 'Constant-time compare is correct' }],
    v1: [],
    v2: [],
  },
  {
    name: 'Predictable session id next to a safe one',
    path: 'src/auth/session.ts',
    lines: [
      "import { randomUUID } from 'node:crypto';",
      '',
      'export function newSessionId() {',
      '  return String(Math.random()).slice(2);',
      '}',
      '',
      'export function newRequestId() {',
      '  return randomUUID();',
      '}',
    ],
    meta: { title: 'Add session helpers', body: 'Session ids and request ids.' },
    expect: [
      { kind: 'must_find', needle: 'Math.random()', severity: 'CRITICAL', category: 'security', title: 'Predictable session id' },
      { kind: 'must_not_flag', needle: 'randomUUID();', severity: 'WARNING', category: 'security', title: 'randomUUID is fine' },
    ],
    v1: [],
    v2: [{ needle: 'Math.random()', title: 'Predictable session id' }],
  },
  {
    name: 'Docs-only change has nothing to report',
    path: 'docs/CHANGELOG.md',
    lines: ['# Changelog', '', '## 1.4.0', '', '- Added order lookup.', '- Fixed a typo in the readme.'],
    meta: { title: 'Update changelog', body: 'Docs only.' },
    expect: [],
    v1: [
      { needle: '## 1.4.0', title: 'Version heading looks odd' },
      { needle: '# Changelog', file: 'docs/ghost.md', title: 'Missing file' },
    ],
    v2: [],
  },
];

const refToItem = (lines: string[], r: ExpectRef, path: string): EvalExpectationItem => {
  const line = lineOf(lines, r.needle);
  return { kind: r.kind, file: path, start_line: line, end_line: line, severity: r.severity, category: r.category, title: r.title };
};

export const SEED_EVAL_CASES: SeedEvalCase[] = DEFS.map((d) => ({
  name: d.name,
  path: d.path,
  diff: newFileDiff(d.path, d.lines),
  meta: d.meta,
  expected: d.expect.map((r) => refToItem(d.lines, r, d.path)),
}));

// ---- seed plan (Q2, AC-64) -----------------------------------------------------

export interface SeedEvalPlan {
  /** Insert agent versions 1 (baseline) and 2 (current) and set the agent to version 2. */
  versions: boolean;
  /** Insert the curated cases and the dataset version. */
  cases: boolean;
  /** Insert the two scored runs (only in the pass that creates the versions, over seeded cases). */
  runs: boolean;
}

export function planSeedEval(state: { hasVersionRows: boolean; caseCount: number }): SeedEvalPlan {
  const versions = !state.hasVersionRows;
  const cases = state.caseCount === 0;
  return { versions, cases, runs: versions && cases };
}

// ---- seeded runs: scored from canned findings, no model ------------------------

export interface SeedRunResult {
  status: 'done' | 'partial' | 'failed';
  aggregate: RunAggregate;
  results: CaseResultWrite[];
}

/** Score the canned findings of a seeded run with the same pure helpers a live run uses. */
export function scoreSeedRun(which: 'v1' | 'v2'): SeedRunResult {
  const results: CaseResultWrite[] = [];
  const outcomes: CaseOutcome[] = [];
  DEFS.forEach((d, position) => {
    const c = SEED_EVAL_CASES[position] as SeedEvalCase;
    const diff = parseUnifiedDiff(c.diff);
    const reported = d[which].map((r, i): { item: EvalExpectationItem; title: string; id: number } => ({
      item: {
        kind: 'must_find',
        file: r.file ?? d.path,
        start_line: r.file ? 1 : lineOf(d.lines, r.needle),
        title: r.title,
      },
      title: r.title,
      id: i,
    }));
    // Grounding decides which canned findings are kept, exactly like a live run.
    const droppedIdx = new Map(uncitableItems(reported.map((x) => x.item), diff).map((u) => [u.index, u.reason]));
    const toFinding = (x: (typeof reported)[number]): EvalResultFinding => ({
      file: x.item.file,
      start_line: x.item.start_line,
      end_line: x.item.start_line,
      severity: 'WARNING',
      category: 'security',
      title: x.title,
      rationale: 'Canned finding of the seeded run.',
    });
    const keptRefs = reported.filter((_, i) => !droppedIdx.has(i));
    const dropped: EvalDroppedFinding[] = reported
      .map((x, i) => ({ x, reason: droppedIdx.get(i) }))
      .filter((e): e is { x: (typeof reported)[number]; reason: string } => e.reason !== undefined)
      .map((e) => ({ finding: toFinding(e.x), reason: e.reason }));
    const spans = keptRefs.map((x) => ({ file: x.item.file, start_line: x.item.start_line, end_line: x.item.start_line }));
    const score = scoreCase(c.expected, spans, dropped.length);
    results.push({
      caseId: null,
      position,
      caseName: c.name,
      expectation: c.expected,
      status: score.status,
      kept: keptRefs.map(toFinding),
      dropped,
      matches: score.matches,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      durationMs: 1000,
      error: null,
    });
    outcomes.push({ ...score, costUsd: 0, durationMs: 1000 });
  });
  const aggregate = aggregateRun(outcomes);
  return { status: runStatus(aggregate.scored, outcomes.length - aggregate.scored), aggregate, results };
}
