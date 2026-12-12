import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StructuredRequest } from '@devdigest/shared';
import { SEED_EVAL_CASES, SEED_EVAL_V1_PROMPT } from '../src/db/seed-evals.js';
import { AGENT_ID, AGENT_REF, WS, makeAgent, makeEnv, reviewFixture, type EvalEnv } from './helpers/eval-fakes.js';

/**
 * AC-39: the seeded case set, run three times against a fake model whose output depends on
 * the system prompt, moves the metrics in the expected direction. No real model is called.
 *
 * The fake reads the system prompt and the case's diff from the request:
 *  - baseline: finds every vulnerability except the two "hard" ones;
 *  - modified (baseline + one extra instruction): also finds the hard ones;
 *  - bad (a deliberately useless prompt): cites the first line of each file, matching nothing.
 */
const HARD = ['src/files/download.ts', 'src/jobs/convert.ts'];
const MODIFIED_PROMPT = `${SEED_EVAL_V1_PROMPT}\nAlso check path handling and shell commands.`;
const BAD_PROMPT = 'BAD PROMPT: comment on the first line of every file and nothing else.';

type Msg = { role: string; content: string };

function fakeModel(req: StructuredRequest<unknown>) {
  const messages = req.messages as Msg[];
  const system = messages.find((m) => m.role === 'system')!.content;
  const user = messages.find((m) => m.role === 'user')!.content;
  const found = SEED_EVAL_CASES.find((c) => user.includes(c.diff.trim()))!;
  const file = found.path;
  if (system.includes('BAD PROMPT')) return reviewFixture([{ file, start: 1 }]);
  const modified = system.includes('Also check path handling');
  if (!modified && HARD.includes(file)) return reviewFixture([]);
  const items = found.expected.filter((i) => i.kind === 'must_find');
  return reviewFixture(items.map((i) => ({ file: i.file, start: i.start_line, end: i.end_line ?? i.start_line })));
}

async function runWith(env: EvalEnv, systemPrompt: string) {
  env.agent.current = makeAgent({ systemPrompt });
  vi.spyOn(env.llm, 'completeStructured').mockImplementation(async (req) => {
    const data = req.schema.parse(fakeModel(req as StructuredRequest<unknown>)) as never;
    return { data, model: req.model, tokensIn: 10, tokensOut: 5, costUsd: 0.001, raw: '{}', attempts: 1 };
  });
  const { run_id } = await env.service.startRun(WS, AGENT_REF, {});
  await env.drain();
  vi.restoreAllMocks();
  return env.service.getRun(WS, run_id);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('seeded set sensitivity (AC-39)', () => {
  it('a bad prompt scores lower than the baseline, and a modified prompt differs from it', async () => {
    const env = makeEnv();
    for (const c of SEED_EVAL_CASES) {
      await env.service.createCase(WS, AGENT_REF, { name: c.name, input_diff: c.diff, input_meta: c.meta, expected_output: c.expected });
    }

    const baseline = await runWith(env, SEED_EVAL_V1_PROMPT);
    const modified = await runWith(env, MODIFIED_PROMPT);
    const bad = await runWith(env, BAD_PROMPT);

    // All three runs completed over the same case set.
    expect([baseline.status, modified.status, bad.status]).toEqual(['done', 'done', 'done']);
    expect(new Set([baseline, modified, bad].map((r) => r.dataset_version)).size).toBe(1);
    // Recall and/or precision move the expected way between baseline and the bad prompt.
    expect(bad.recall).not.toBeNull();
    expect(baseline.recall).toBeGreaterThan(bad.recall as number);
    expect(baseline.passed).toBeGreaterThan(bad.passed);
    // At least one metric differs between baseline and the modified prompt.
    expect([modified.recall !== baseline.recall, modified.precision !== baseline.precision, modified.passed !== baseline.passed]).toContain(true);
    expect(modified.recall).toBeGreaterThan(baseline.recall as number);
  });
});
