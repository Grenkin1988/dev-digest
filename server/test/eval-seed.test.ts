import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EvalCaseSave } from '@devdigest/shared';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { SECURITY_REVIEWER_PROMPT } from '../src/db/seed-prompts.js';
import {
  SEED_EVAL_AGENT,
  SEED_EVAL_CASES,
  SEED_EVAL_V1_PROMPT,
  planSeedEval,
  scoreSeedRun,
} from '../src/db/seed-evals.js';
import { uncitableItems } from '../src/modules/eval/helpers.js';

/**
 * The curated eval fixture (`seed-evals.ts`) is pure data + pure scoring, so everything the
 * seed promises (AC-34, AC-64) is checkable without a database or a model.
 */
const kindsOf = (c: (typeof SEED_EVAL_CASES)[number]) => c.expected.map((i) => i.kind);

describe('seeded case set (AC-34)', () => {
  it('has at least 8 cases: ≥5 with must_find, ≥3 with must_not_flag, ≥1 empty', () => {
    // The mix the sensitivity check and the demo rely on.
    expect(SEED_EVAL_CASES.length).toBeGreaterThanOrEqual(8);
    expect(SEED_EVAL_CASES.filter((c) => kindsOf(c).includes('must_find')).length).toBeGreaterThanOrEqual(5);
    expect(SEED_EVAL_CASES.filter((c) => kindsOf(c).includes('must_not_flag')).length).toBeGreaterThanOrEqual(3);
    expect(SEED_EVAL_CASES.filter((c) => c.expected.length === 0).length).toBeGreaterThanOrEqual(1);
  });

  it('every case is a valid, saveable case and every expectation is citable (AC-7)', () => {
    for (const c of SEED_EVAL_CASES) {
      const diff = parseUnifiedDiff(c.diff);
      // A case that grounding would make unwinnable must never be seeded.
      expect(diff.files.length, c.name).toBeGreaterThan(0);
      expect(uncitableItems(c.expected, diff), c.name).toEqual([]);
      expect(EvalCaseSave.safeParse({ name: c.name, input_diff: c.diff, input_meta: c.meta, expected_output: c.expected }).success, c.name).toBe(true);
    }
    expect(new Set(SEED_EVAL_CASES.map((c) => c.name)).size).toBe(SEED_EVAL_CASES.length);
  });

  it('contains no real-looking secret; secret-like strings are obviously fake', () => {
    const all = SEED_EVAL_CASES.map((c) => c.diff).join('\n');
    // Provider key shapes and PEM headers must not appear in any seeded diff.
    expect(all).not.toMatch(/AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|xox[bpsa]-|sk-[A-Za-z0-9]{20,}/);
    for (const m of all.matchAll(/[A-Za-z0-9_]*(?:sk_test|token|secret)_[A-Za-z0-9_]+/gi)) {
      expect(m[0], m[0]).toMatch(/FAKE/);
    }
  });
});

describe('planSeedEval (AC-64, Q2)', () => {
  it('a fresh agent gets versions, cases and the two runs', () => {
    expect(planSeedEval({ hasVersionRows: false, caseCount: 0 })).toEqual({ versions: true, cases: true, runs: true });
  });

  it('an agent that already has version rows gets no versions and no runs, only missing cases', () => {
    // Re-seeding never adds or changes version rows.
    expect(planSeedEval({ hasVersionRows: true, caseCount: 0 })).toEqual({ versions: false, cases: true, runs: false });
    expect(planSeedEval({ hasVersionRows: true, caseCount: 3 })).toEqual({ versions: false, cases: false, runs: false });
  });

  it('cases the user already made are kept: no seeded cases and no runs over them', () => {
    // The two seeded runs reference the seeded cases, so they need them to exist.
    expect(planSeedEval({ hasVersionRows: false, caseCount: 2 })).toEqual({ versions: true, cases: false, runs: false });
  });
});

describe('seeded prompts (AC-64)', () => {
  it('version 2 equals docs/agent-prompts/security-reviewer.md (frontmatter stripped, EOL normalised)', () => {
    const doc = readFileSync(resolve(__dirname, '../../docs/agent-prompts/security-reviewer.md'), 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/^---\n[\s\S]*?\n---\n/, '');
    // The seeded constant is the prompt the live agent reviews with.
    expect(SECURITY_REVIEWER_PROMPT.replace(/\r\n/g, '\n').trim()).toBe(doc.trim());
    expect(SEED_EVAL_AGENT).toBe('Security Reviewer');
  });

  it('version 1 is an older, shorter baseline variant', () => {
    expect(SEED_EVAL_V1_PROMPT).not.toBe(SECURITY_REVIEWER_PROMPT);
    expect(SEED_EVAL_V1_PROMPT.length).toBeLessThan(SECURITY_REVIEWER_PROMPT.length);
  });
});

describe('seeded runs (AC-34: made without any model call)', () => {
  it('both runs are done, cover every case and v2 beats v1 on recall', () => {
    const v1 = scoreSeedRun('v1');
    const v2 = scoreSeedRun('v2');
    // Scored by the pure helpers from canned findings; the visible delta is the demo story.
    expect(v1.status).toBe('done');
    expect(v2.status).toBe('done');
    expect(v1.results).toHaveLength(SEED_EVAL_CASES.length);
    expect(v2.results).toHaveLength(SEED_EVAL_CASES.length);
    expect(v2.aggregate.recall).toBeGreaterThan(v1.aggregate.recall ?? 0);
  });

  it('v1 includes a hallucinated citation that grounding dropped', () => {
    // So the demo has a non-100% citation accuracy and an invalid-citation count.
    expect(scoreSeedRun('v1').aggregate.invalidCitations).toBeGreaterThan(0);
    expect(scoreSeedRun('v2').aggregate.invalidCitations).toBe(0);
  });
});
