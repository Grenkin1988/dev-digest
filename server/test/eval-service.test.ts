import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StructuredOutputError } from '@devdigest/reviewer-core';
import type { EvalCaseDraft } from '@devdigest/shared';
import { EVAL_TASK_LINE, INTERRUPT_AFTER_MS, MAX_CASES_PER_RUN } from '../src/modules/eval/constants.js';
import type { FindingSource } from '../src/modules/eval/ports.js';
import {
  AGENT_ID,
  AGENT_REF,
  FINDING_ID,
  HOST_ID,
  OTHER_WS,
  SKILL_ID,
  WS,
  caseBody,
  makeAgent,
  makeSkill,
  makeEnv,
  mustFind,
  reviewFixture,
  type EvalEnv,
} from './helpers/eval-fakes.js';

/**
 * Service-level tests with an in-memory store and the shared fake LLM (no DB, no network).
 * The clock is fixed and advanced explicitly.
 */
let env: EvalEnv;

beforeEach(() => {
  env = makeEnv();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const findingSource = (over: Partial<FindingSource['finding']> = {}, patch: string | null = '@@ -1,3 +1,6 @@\n a\n+b\n+c\n+d\n e\n f\n'): FindingSource => ({
  workspaceId: WS,
  finding: {
    id: FINDING_ID,
    file: 'src/auth.ts',
    startLine: 2,
    endLine: 3,
    severity: 'CRITICAL',
    category: 'security',
    title: 'Hardcoded key',
    state: 'accepted',
    ...over,
  },
  agentId: AGENT_ID,
  pull: { title: 'Add auth', body: 'Adds login helpers.' },
  files: [{ path: 'src/auth.ts', patch }],
});

const hasStatus = (status: number) => expect.objectContaining({ statusCode: status });

describe('draftFromFinding (AC-1, AC-2, AC-3, AC-5, AC-6, AC-11)', () => {
  it('an accepted finding drafts one must_find item with the PR meta, and persists nothing', async () => {
    env.finding.current = findingSource();
    const draft: EvalCaseDraft = await env.service.draftFromFinding(WS, FINDING_ID);
    // The modal opens pre-filled from the finding; the draft endpoint saves nothing.
    expect(draft).toMatchObject({
      name: 'Hardcoded key',
      diff_notice: null,
      input_meta: { title: 'Add auth', body: 'Adds login helpers.' },
      expected_output: [
        { kind: 'must_find', file: 'src/auth.ts', start_line: 2, end_line: 3, severity: 'CRITICAL', category: 'security', title: 'Hardcoded key' },
      ],
      owner_agent_id: AGENT_ID,
      existing_case_id: null,
      source_finding_id: FINDING_ID,
    });
    expect(draft.input_diff).toContain('diff --git a/src/auth.ts b/src/auth.ts');
    expect(env.store.cases.size).toBe(0);
  });

  it('a dismissed finding drafts a must_not_flag item', async () => {
    env.finding.current = findingSource({ state: 'dismissed' });
    const draft = await env.service.draftFromFinding(WS, FINDING_ID);
    // A dismissed finding is something the agent should not flag.
    expect(draft.expected_output[0]?.kind).toBe('must_not_flag');
  });

  it('a finding that is neither accepted nor dismissed is refused', async () => {
    env.finding.current = findingSource({ state: 'open' });
    // AC-3 hides the action; the endpoint refuses it too, with 400.
    await expect(env.service.draftFromFinding(WS, FINDING_ID)).rejects.toEqual(hasStatus(400));
  });

  it('a finding of another workspace is 404', async () => {
    env.finding.current = findingSource();
    // Cross-workspace ids are indistinguishable from missing ones.
    await expect(env.service.draftFromFinding(OTHER_WS, FINDING_ID)).rejects.toEqual(hasStatus(404));
  });

  it('no stored patch → input_diff null and the no_patch notice', async () => {
    env.finding.current = findingSource({}, null);
    const draft = await env.service.draftFromFinding(WS, FINDING_ID);
    // The user pastes a diff instead (AC-6); the case is not blocked.
    expect(draft).toMatchObject({ input_diff: null, diff_notice: 'no_patch' });
  });

  it('lines outside every hunk → lines_not_covered notice, diff still returned', async () => {
    env.finding.current = findingSource({ startLine: 90, endLine: 95 });
    const draft = await env.service.draftFromFinding(WS, FINDING_ID);
    // The hunk covers lines 1-6 only.
    expect(draft.diff_notice).toBe('lines_not_covered');
    expect(draft.input_diff).not.toBeNull();
  });

  it('the review agent is preselected only when it exists in the workspace (AC-5)', async () => {
    env.finding.current = { ...findingSource(), agentId: '44444444-4444-4444-8444-444444444444' };
    // The review's agent id has no FK and may be stale: then the user must pick one.
    expect((await env.service.draftFromFinding(WS, FINDING_ID)).owner_agent_id).toBeNull();
  });

  it('flags a case already made from the finding (AC-11)', async () => {
    env.finding.current = findingSource();
    const created = await env.service.createCase(WS, AGENT_REF, caseBody({ source_finding_id: FINDING_ID }));
    const draft = await env.service.draftFromFinding(WS, FINDING_ID);
    // The modal warns but still lets the user save.
    expect(draft.existing_case_id).toBe(created.id);
  });
});

describe('case CRUD (AC-4, AC-7..10, AC-12)', () => {
  it('create stores the case and bumps the dataset version by 1 each write', async () => {
    await env.service.createCase(WS, AGENT_REF, caseBody());
    expect(env.store.datasetVersion({ kind: 'agent', id: AGENT_ID })).toBe(1);
    await env.service.createCase(WS, AGENT_REF, caseBody({ name: 'second' }));
    // Every case write bumps the owner's version by exactly 1.
    expect(env.store.datasetVersion({ kind: 'agent', id: AGENT_ID })).toBe(2);
  });

  it('stores source_finding_id on create only; an edit cannot change it (AC-12)', async () => {
    const created = await env.service.createCase(WS, AGENT_REF, caseBody({ source_finding_id: FINDING_ID }));
    const edited = await env.service.updateCase(
      WS,
      created.id,
      caseBody({ notes: 'n', source_finding_id: '55555555-5555-4555-8555-555555555555' }),
    );
    // Traceability only: the link set at creation stays.
    expect(edited.source_finding_id).toBe(FINDING_ID);
  });

  it('trims the name', async () => {
    const created = await env.service.createCase(WS, AGENT_REF, caseBody({ name: '  padded  ' }));
    // Names are unique after trim, so they are stored trimmed.
    expect(created.name).toBe('padded');
  });

  it('an agent outside the workspace is 404', async () => {
    await expect(env.service.createCase(OTHER_WS, AGENT_REF, caseBody())).rejects.toEqual(hasStatus(404));
    await expect(env.service.listCases(OTHER_WS, AGENT_REF)).rejects.toEqual(hasStatus(404));
  });

  it('rejects unknown fields and a missing name with 400 field errors', async () => {
    // The contract is strict; the service answers 400 (not 422) with the offending fields.
    await expect(env.service.createCase(WS, AGENT_REF, { ...caseBody(), extra: 1 })).rejects.toMatchObject({ statusCode: 400 });
    await expect(env.service.createCase(WS, AGENT_REF, caseBody({ name: '   ' }))).rejects.toMatchObject({
      statusCode: 400,
      details: { fields: { name: expect.any(Array) } },
    });
  });

  it('rejects a diff that does not parse to a file', async () => {
    // "Must parse as a unified diff" (≥1 file).
    await expect(env.service.createCase(WS, AGENT_REF, caseBody({ input_diff: 'not a diff' }))).rejects.toMatchObject({
      statusCode: 400,
      details: { fields: { input_diff: expect.any(Array) } },
    });
  });

  it('rejects an expectation item no hunk covers, naming the item and the reason (AC-7)', async () => {
    const body = caseBody({ expected_output: [mustFind('src/auth.ts', 2), mustFind('src/other.ts', 1), mustFind('src/auth.ts', 99)] });
    // Item 1 is on a file outside the diff and item 2 outside every hunk: both unwinnable.
    await expect(env.service.createCase(WS, AGENT_REF, body)).rejects.toMatchObject({
      statusCode: 400,
      details: {
        fields: {
          expected_output: [
            { index: 1, reason: expect.stringContaining('not present in diff') },
            { index: 2, reason: expect.stringContaining('do not intersect') },
          ],
        },
      },
    });
    expect(env.store.cases.size).toBe(0);
  });

  it('a duplicate name is 409 with { field: "name" } (AC-10)', async () => {
    await env.service.createCase(WS, AGENT_REF, caseBody());
    // The unique-name rule is enforced by the store, so a race cannot slip through.
    await expect(env.service.createCase(WS, AGENT_REF, caseBody())).rejects.toMatchObject({
      statusCode: 409,
      details: { field: 'name' },
    });
  });

  it('edit stores the change and bumps the version; a missing case is 404; a rename onto another case is 409 (AC-8)', async () => {
    const a = await env.service.createCase(WS, AGENT_REF, caseBody());
    await env.service.createCase(WS, AGENT_REF, caseBody({ name: 'other' }));
    const edited = await env.service.updateCase(WS, a.id, caseBody({ notes: 'changed' }));
    expect(edited.notes).toBe('changed');
    // Two creates plus one edit = version 3.
    expect(env.store.datasetVersion({ kind: 'agent', id: AGENT_ID })).toBe(3);
    await expect(env.service.updateCase(WS, '66666666-6666-4666-8666-666666666666', caseBody())).rejects.toEqual(hasStatus(404));
    await expect(env.service.updateCase(WS, a.id, caseBody({ name: 'other' }))).rejects.toMatchObject({ statusCode: 409 });
  });

  it('delete removes the case and bumps the version (AC-9)', async () => {
    const a = await env.service.createCase(WS, AGENT_REF, caseBody());
    await env.service.deleteCase(WS, a.id);
    // The list no longer shows it and the version moved on.
    expect(await env.service.listCases(WS, AGENT_REF)).toHaveLength(0);
    expect(env.store.datasetVersion({ kind: 'agent', id: AGENT_ID })).toBe(2);
    await expect(env.service.deleteCase(WS, a.id)).rejects.toEqual(hasStatus(404));
  });
});

describe('startRun (AC-14, AC-21..24)', () => {
  const seedCases = async (n: number) => {
    for (let i = 0; i < n; i++) await env.service.createCase(WS, AGENT_REF, caseBody({ name: `case ${i}` }));
  };

  it('stores a queued run holding the full snapshot and schedules execution (AC-14)', async () => {
    env.skills.current = [{ id: '77777777-7777-4777-8777-777777777777', version: 4, name: 'Sec', description: 'd', body: 'Check secrets.' }];
    await seedCases(2);
    const res = await env.service.startRun(WS, AGENT_REF, {});
    const run = env.store.runs.get(res.run_id)!;
    // 202 body is { run_id, status: 'queued' }; the run row freezes everything it will execute.
    expect(res).toEqual({ run_id: run.id, status: 'queued' });
    expect(run).toMatchObject({
      status: 'queued',
      datasetVersion: 2,
      agentVersion: 3,
      provider: 'openai',
      model: 'gpt-4.1',
      strategy: 'single-pass',
      progressTotal: 2,
      skillVersions: [{ skill_id: '77777777-7777-4777-8777-777777777777', version: 4 }],
    });
    expect(run.snapshot.systemPrompt).toBe('You are the baseline reviewer.');
    expect(run.snapshot.skills).toEqual([{ id: '77777777-7777-4777-8777-777777777777', version: 4, name: 'Sec', description: 'd', body: 'Check secrets.' }]);
    expect(run.snapshot.cases.map((c) => c.name)).toEqual(['case 0', 'case 1']);
    // Nothing ran yet: the model is only called by the scheduled background task.
    expect(env.scheduled).toHaveLength(1);
    expect(env.llm.calls).toHaveLength(0);
  });

  it('rejects unknown body fields and a case_id the agent does not own with 400', async () => {
    await seedCases(1);
    // case_id selects a single-case run (SPEC-04), but only for a case of this agent.
    await expect(env.service.startRun(WS, AGENT_REF, { case_id: '88888888-8888-4888-8888-888888888888' })).rejects.toEqual(hasStatus(400));
    await expect(env.service.startRun(WS, AGENT_REF, { x: 1 })).rejects.toEqual(hasStatus(400));
  });

  it('an agent without cases is 400 "No eval cases" (AC-21)', async () => {
    await expect(env.service.startRun(WS, AGENT_REF, {})).rejects.toMatchObject({ statusCode: 400, message: 'No eval cases' });
  });

  it('more than the case limit is 400 naming the limit (AC-23)', async () => {
    await seedCases(MAX_CASES_PER_RUN + 1);
    await expect(env.service.startRun(WS, AGENT_REF, {})).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining(String(MAX_CASES_PER_RUN)),
    });
  });

  it('an unknown or foreign agent is 404', async () => {
    await expect(env.service.startRun(OTHER_WS, AGENT_REF, {})).rejects.toEqual(hasStatus(404));
  });

  it('a second start while one is queued is 409 with the active run id (AC-22)', async () => {
    await seedCases(1);
    const first = await env.service.startRun(WS, AGENT_REF, {});
    // The store allows one active run per owner, so the loser learns the winner's id.
    await expect(env.service.startRun(WS, AGENT_REF, {})).rejects.toMatchObject({
      statusCode: 409,
      details: { active_run_id: first.run_id },
    });
  });

  it('a disabled agent may be evaluated', async () => {
    env.agent.current = makeAgent({ enabled: false });
    await seedCases(1);
    // Evals are about the config, not about whether the agent runs on PRs.
    await expect(env.service.startRun(WS, AGENT_REF, {})).resolves.toMatchObject({ status: 'queued' });
  });

  it('a run stuck for over 30 minutes is persisted as failed "interrupted" and a new run is allowed (AC-24)', async () => {
    await seedCases(1);
    const stuck = await env.service.startRun(WS, AGENT_REF, {});
    env.clock.advance(INTERRUPT_AFTER_MS + 1);
    const next = await env.service.startRun(WS, AGENT_REF, {});
    // The sweep runs before the insert, so the unique-active slot is free again.
    expect(env.store.runs.get(stuck.run_id)).toMatchObject({ status: 'failed', error: 'interrupted' });
    expect(next.run_id).not.toBe(stuck.run_id);
  });

  it('reading the runs sweeps too (AC-24)', async () => {
    await seedCases(1);
    const stuck = await env.service.startRun(WS, AGENT_REF, {});
    env.clock.advance(INTERRUPT_AFTER_MS + 1);
    const runs = await env.service.listRuns(WS, AGENT_REF);
    // The list itself shows the interrupted failure.
    expect(runs).toMatchObject([{ id: stuck.run_id, status: 'failed', error: 'interrupted' }]);
    const detail = await env.service.getRun(WS, stuck.run_id);
    expect(detail.status).toBe('failed');
  });
});

describe('execution (AC-15, AC-17..20, AC-25)', () => {
  const startWith = async (cases: { name: string; expected: ReturnType<typeof mustFind>[] }[]) => {
    for (const c of cases) {
      await env.service.createCase(WS, AGENT_REF, caseBody({ name: c.name, expected_output: c.expected }));
    }
    return env.service.startRun(WS, AGENT_REF, {});
  };

  it('scores every case, aggregates the run and marks it done (AC-17..19)', async () => {
    const { run_id } = await startWith([
      { name: 'a', expected: [mustFind('src/auth.ts', 2)] },
      { name: 'b', expected: [mustFind('src/auth.ts', 5)] },
    ]);
    await env.drain();
    const run = await env.service.getRun(WS, run_id);
    // The model's one finding (line 2) hits case a and misses case b: recall 1/2, precision 1/2.
    expect(run).toMatchObject({ status: 'done', progress: { done: 2, total: 2 }, scored: 2, passed: 1, recall: 0.5, precision: 0.5, citation_accuracy: 1, invalid_citations: 0 });
    expect(run.case_results.map((r) => [r.case_name, r.status])).toEqual([['a', 'passed'], ['b', 'failed']]);
    expect(run.case_results[0]?.matches).toEqual([{ item_index: 0, finding_index: 0 }]);
    // Mock provider reports $0.001 per call, so the run cost is the sum, not unknown.
    expect(run.cost_usd).toBeCloseTo(0.002);
  });

  it('records grounding drops with their reason and counts them as invalid citations', async () => {
    env = makeEnv({ structured: reviewFixture([{ file: 'src/auth.ts', start: 2 }, { file: 'src/ghost.ts', start: 1 }]) });
    const { run_id } = await startWith([{ name: 'a', expected: [mustFind('src/auth.ts', 2)] }]);
    await env.drain();
    const run = await env.service.getRun(WS, run_id);
    // The hallucinated file is dropped by grounding, lowering citation accuracy only.
    expect(run.invalid_citations).toBe(1);
    expect(run.citation_accuracy).toBeCloseTo(0.5);
    expect(run.case_results[0]?.dropped[0]).toMatchObject({ finding: { file: 'src/ghost.ts' }, reason: expect.stringContaining('not present in diff') });
  });

  it('runs each case with the snapshot config, the fixed task line and a fenced PR description (AC-15)', async () => {
    env.skills.current = [{ id: '77777777-7777-4777-8777-777777777777', version: 1, name: 'Sec', description: '', body: 'Check secrets.' }];
    await startWith([{ name: 'a', expected: [mustFind('src/auth.ts', 2)] }]);
    await env.drain();
    const req = env.llm.calls[0]!.req as { model: string; messages: { role: string; content: string }[] };
    const system = req.messages.find((m) => m.role === 'system')!.content;
    const user = req.messages.find((m) => m.role === 'user')!.content;
    // The agent config and the one task line reach the model; PR text only inside the fence.
    expect(req.model).toBe('gpt-4.1');
    expect(system).toContain('You are the baseline reviewer.');
    expect(user).toContain(EVAL_TASK_LINE);
    expect(user).toContain('<untrusted source="pr-description">\nAdd auth\n\nAdds login helpers.\n</untrusted>');
    expect(user).toContain('### Skill: Sec');
    // No repo-intel, intent, project context or callers.
    expect(user).not.toMatch(/Repo skeleton|Project context|Stated intent|Callers of changed symbols/);
  });

  it('a failing model call marks that case error, keeps going, and the run is partial with unknown cost (AC-20, AC-25)', async () => {
    const { run_id } = await startWith([
      { name: 'a', expected: [mustFind('src/auth.ts', 2)] },
      { name: 'b', expected: [mustFind('src/auth.ts', 2)] },
    ]);
    vi.spyOn(env.llm, 'completeStructured').mockRejectedValueOnce(new Error('rate limited\nsecret detail'));
    await env.drain();
    const run = await env.service.getRun(WS, run_id);
    // The first case errors with only the first line of the reason; the second still runs.
    expect(run.case_results[0]).toMatchObject({ status: 'error', error: 'rate limited', tokens_in: 0, tokens_out: 0, cost_usd: null });
    expect(run.case_results[1]?.status).toBe('passed');
    // Errored cases leave the denominators; their unknown cost makes the run cost unknown, not $0.
    expect(run).toMatchObject({ status: 'partial', scored: 1, passed: 1, recall: 1, cost_usd: null });
  });

  it('a structured-output failure keeps its spent tokens and cost (AC-20)', async () => {
    const { run_id } = await startWith([{ name: 'a', expected: [mustFind('src/auth.ts', 2)] }]);
    vi.spyOn(env.llm, 'completeStructured').mockRejectedValueOnce(
      new StructuredOutputError('Mock', { schemaName: 'Review', attempts: 2, issues: '- x: bad', finishReason: 'stop', tokensIn: 120, tokensOut: 30, costUsd: 0.004, raw: '{}' }),
    );
    await env.drain();
    const run = await env.service.getRun(WS, run_id);
    // Every attempt was paid for, so the error result still carries the spend; the lone case errored → failed.
    expect(run.case_results[0]).toMatchObject({ status: 'error', tokens_in: 120, tokens_out: 30, cost_usd: 0.004 });
    expect(run).toMatchObject({ status: 'failed', scored: 0, recall: null, precision: null, citation_accuracy: null, cost_usd: 0.004 });
  });

  it('a missing provider key errors every case and the run ends failed (AC-19)', async () => {
    const { run_id } = await startWith([{ name: 'a', expected: [] }, { name: 'b', expected: [] }]);
    env.deps.llm = async () => {
      throw new Error('OPENAI_API_KEY is not configured');
    };
    await env.drain();
    const run = await env.service.getRun(WS, run_id);
    // Nothing was scored.
    expect(run.status).toBe('failed');
    expect(run.case_results.map((r) => r.status)).toEqual(['error', 'error']);
  });

  it('an empty-expectation case passes when the model keeps nothing', async () => {
    env = makeEnv({ structured: reviewFixture([]) });
    const { run_id } = await startWith([{ name: 'quiet', expected: [] }]);
    await env.drain();
    const run = await env.service.getRun(WS, run_id);
    // Zero kept findings on an empty list is a pass; recall/precision are n/a.
    expect(run).toMatchObject({ status: 'done', passed: 1, recall: null, precision: null });
  });

  it('the last result of a case (Q4) shows in the case list after a run', async () => {
    await startWith([{ name: 'a', expected: [mustFind('src/auth.ts', 2)] }]);
    await env.drain();
    const [item] = await env.service.listCases(WS, AGENT_REF);
    // expected_count counts must_find items, got_count the kept findings; SPEC-04 adds the case's duration and cost.
    expect(item?.last_result).toEqual({ status: 'passed', expected_count: 1, got_count: 1, duration_ms: 0, cost_usd: 0.001 });
  });
});

describe('isolation of a started run (AC-16, AC-37, IMP8)', () => {
  it('editing and deleting a case, and changing the agent, after start leave the run inputs and results unchanged', async () => {
    env.skills.current = [{ id: '77777777-7777-4777-8777-777777777777', version: 1, name: 'Sec', description: '', body: 'Old skill body.' }];
    const a = await env.service.createCase(WS, AGENT_REF, caseBody({ name: 'keep me' }));
    const b = await env.service.createCase(WS, AGENT_REF, caseBody({ name: 'drop me', expected_output: [mustFind('src/auth.ts', 5)] }));
    const { run_id } = await env.service.startRun(WS, AGENT_REF, {});
    const before = structuredClone(env.store.runs.get(run_id)!.snapshot);

    // After the run started: edit one case, delete the other, change the agent prompt and the skill.
    await env.service.updateCase(WS, a.id, caseBody({ name: 'renamed', expected_output: [] }));
    await env.service.deleteCase(WS, b.id);
    env.agent.current = makeAgent({ systemPrompt: 'NEW PROMPT', model: 'other-model' });
    env.skills.current = [{ id: '77777777-7777-4777-8777-777777777777', version: 2, name: 'Sec', description: '', body: 'New skill body.' }];
    await env.drain();

    const run = await env.service.getRun(WS, run_id);
    const req = env.llm.calls[0]!.req as { model: string; messages: { role: string; content: string }[] };
    // The run kept its frozen snapshot and used the old prompt, model, skill and expectations.
    expect(env.store.runs.get(run_id)!.snapshot).toEqual(before);
    expect(run.system_prompt).toBe('You are the baseline reviewer.');
    expect(req.model).toBe('gpt-4.1');
    expect(req.messages.map((m) => m.content).join('\n')).toContain('Old skill body.');
    expect(req.messages.map((m) => m.content).join('\n')).not.toContain('NEW PROMPT');
    expect(run.case_results.map((r) => [r.case_name, r.status])).toEqual([['keep me', 'passed'], ['drop me', 'failed']]);
    // The deleted case's result is kept (AC-9) and still points at its old id.
    expect(run.case_results[1]?.case_id).toBe(b.id);
    expect(run.dataset_version).toBe(2);
  });

  it('stops quietly when the run is swept to failed in the middle of execution', async () => {
    for (const n of ['a', 'b', 'c']) await env.service.createCase(WS, AGENT_REF, caseBody({ name: n }));
    const { run_id } = await env.service.startRun(WS, AGENT_REF, {});
    const original = env.llm.completeStructured.bind(env.llm);
    const spy = vi.spyOn(env.llm, 'completeStructured').mockImplementation(async (req) => {
      // While the first case is in flight, 30+ minutes pass and the owner's runs are read.
      env.clock.advance(INTERRUPT_AFTER_MS + 1);
      await env.service.listRuns(WS, AGENT_REF);
      return original(req);
    });
    await env.drain();
    // The executor sees its first write rejected and makes no further model call.
    expect(spy).toHaveBeenCalledTimes(1);
    expect(env.store.runs.get(run_id)).toMatchObject({ status: 'failed', error: 'interrupted' });
    expect(env.store.results).toHaveLength(0);
  });

  it('stops quietly when the run no longer exists (agent deleted mid-run)', async () => {
    await env.service.createCase(WS, AGENT_REF, caseBody());
    await env.service.createCase(WS, AGENT_REF, caseBody({ name: 'second' }));
    await env.service.startRun(WS, AGENT_REF, {});
    const original = env.llm.completeStructured.bind(env.llm);
    const spy = vi.spyOn(env.llm, 'completeStructured').mockImplementation(async (req) => {
      await env.store.deleteOwnerData(WS, { kind: 'agent', id: AGENT_ID });
      return original(req);
    });
    await env.drain();
    // The vanished run is not resurrected and the second case is never sent to the model.
    expect(spy).toHaveBeenCalledTimes(1);
    expect(env.store.runs.size).toBe(0);
    expect(env.store.results).toHaveLength(0);
  });
});

describe('run reads (workspace scope)', () => {
  it('a run of another workspace is 404', async () => {
    await env.service.createCase(WS, AGENT_REF, caseBody());
    const { run_id } = await env.service.startRun(WS, AGENT_REF, {});
    await expect(env.service.getRun(OTHER_WS, run_id)).rejects.toEqual(hasStatus(404));
  });

  it('lists runs newest first', async () => {
    await env.service.createCase(WS, AGENT_REF, caseBody());
    const first = await env.service.startRun(WS, AGENT_REF, {});
    await env.drain();
    env.clock.advance(1000);
    const second = await env.service.startRun(WS, AGENT_REF, {});
    // Newest run on top of the history.
    expect((await env.service.listRuns(WS, AGENT_REF)).map((r) => r.id)).toEqual([second.run_id, first.run_id]);
  });
});

// ---- SPEC-04 ---------------------------------------------------------------------

const SKILL_REF = { kind: 'skill' as const, id: SKILL_ID };
const UNKNOWN_ID = '88888888-8888-4888-8888-888888888888';

describe('single-case runs (AC-55, AC-56)', () => {
  it('snapshots only the chosen case with scope single_case and total 1', async () => {
    const a = await env.service.createCase(WS, AGENT_REF, caseBody({ name: 'a' }));
    await env.service.createCase(WS, AGENT_REF, caseBody({ name: 'b' }));
    const { run_id } = await env.service.startRun(WS, AGENT_REF, { case_id: a.id });
    const run = env.store.runs.get(run_id)!;
    // One case in the snapshot, so only that case runs and is scored.
    expect(run).toMatchObject({ scope: 'single_case', progressTotal: 1 });
    expect(run.snapshot.cases.map((c) => c.name)).toEqual(['a']);
    await env.drain();
    expect((await env.service.getRun(WS, run_id)).scope).toBe('single_case');
  });

  it('is allowed even when the agent has more cases than a full run may take', async () => {
    let first = '';
    for (let i = 0; i <= MAX_CASES_PER_RUN; i++) {
      const c = await env.service.createCase(WS, AGENT_REF, caseBody({ name: `c${i}` }));
      if (i === 0) first = c.id;
    }
    // The 50-case cap protects full runs only; one case is always cheap.
    await expect(env.service.startRun(WS, AGENT_REF, { case_id: first })).resolves.toMatchObject({ status: 'queued' });
  });

  it('a case that does not belong to the agent is 400 with fields.case_id', async () => {
    await env.service.createCase(WS, AGENT_REF, caseBody());
    const skillCase = await env.service.createCase(WS, SKILL_REF, caseBody({ name: 'skill case' }));
    // A missing case and a case of another owner are both refused at the field.
    await expect(env.service.startRun(WS, AGENT_REF, { case_id: UNKNOWN_ID })).rejects.toMatchObject({
      statusCode: 400,
      details: { fields: { case_id: expect.any(Array) } },
    });
    await expect(env.service.startRun(WS, AGENT_REF, { case_id: skillCase.id })).rejects.toMatchObject({
      statusCode: 400,
      details: { fields: { case_id: expect.any(Array) } },
    });
  });

  it('shares the one-active-run limit with full runs (409 with the active run id)', async () => {
    const a = await env.service.createCase(WS, AGENT_REF, caseBody());
    const full = await env.service.startRun(WS, AGENT_REF, {});
    // The same partial unique index covers both scopes.
    await expect(env.service.startRun(WS, AGENT_REF, { case_id: a.id })).rejects.toMatchObject({
      statusCode: 409,
      details: { active_run_id: full.run_id },
    });
  });

  it('a non-uuid case_id is 400', async () => {
    // The contract only accepts a uuid.
    await expect(env.service.startRun(WS, AGENT_REF, { case_id: 'nope' })).rejects.toEqual(hasStatus(400));
  });
});

describe('skill-owned cases and runs (AC-59, AC-60, AC-68)', () => {
  it('creates and lists a skill case with owner_kind skill, with the last result after a run', async () => {
    const created = await env.service.createCase(WS, SKILL_REF, caseBody());
    // The same case rules apply; only the owner differs.
    expect(created).toMatchObject({ owner_kind: 'skill', owner_id: SKILL_ID });
    await env.service.startRun(WS, SKILL_REF, { host_agent_id: AGENT_ID });
    await env.drain();
    const [item] = await env.service.listCases(WS, SKILL_REF);
    // The last result now also carries how long the case took and what it cost.
    expect(item?.last_result).toMatchObject({ status: 'passed', expected_count: 1, got_count: 1, duration_ms: 0 });
    expect(item?.last_result?.cost_usd).toBeCloseTo(0.001);
  });

  it('an unknown skill, or one from another workspace, is 404', async () => {
    // Every id is checked against the caller's workspace.
    await expect(env.service.listCases(OTHER_WS, SKILL_REF)).rejects.toEqual(hasStatus(404));
    env.skill.current = undefined;
    await expect(env.service.createCase(WS, SKILL_REF, caseBody())).rejects.toEqual(hasStatus(404));
    await expect(env.service.startRun(WS, SKILL_REF, { host_agent_id: AGENT_ID })).rejects.toEqual(hasStatus(404));
  });

  it('freezes the host config and exactly this skill (AC-59)', async () => {
    env.moreAgents.current = [makeAgent({ id: HOST_ID, name: 'Host', systemPrompt: 'Host prompt.', provider: 'anthropic', model: 'sonnet', strategy: null, version: 7 })];
    // The host also has a linked skill; a skill run must not use it.
    env.skills.current = [{ id: UNKNOWN_ID, version: 1, name: 'Other', description: 'd', body: 'OTHER-BODY' }];
    await env.service.createCase(WS, SKILL_REF, caseBody());
    const { run_id } = await env.service.startRun(WS, SKILL_REF, { host_agent_id: HOST_ID });
    const run = env.store.runs.get(run_id)!;
    expect(run).toMatchObject({
      ownerKind: 'skill',
      ownerId: SKILL_ID,
      scope: 'full',
      agentVersion: 7,
      provider: 'anthropic',
      model: 'sonnet',
      strategy: 'single-pass',
      skillVersions: [{ skill_id: SKILL_ID, version: 2 }],
    });
    // The snapshot names the host, its version, the skill and its version, and holds only this skill.
    expect(run.snapshot).toMatchObject({
      systemPrompt: 'Host prompt.',
      hostAgentId: HOST_ID,
      hostAgentVersion: 7,
      skillId: SKILL_ID,
      skillVersion: 2,
    });
    expect(run.snapshot.skills.map((x) => x.id)).toEqual([SKILL_ID]);
    await env.drain();
    const sent = JSON.stringify(env.llm.calls[0]!.req);
    expect(sent).toContain('Never build SQL by concatenation.');
    expect(sent).not.toContain('OTHER-BODY');
    expect((await env.service.getRun(WS, run_id)).host_agent_id).toBe(HOST_ID);
  });

  it('a missing or invalid host is 400 with fields.host_agent_id', async () => {
    await env.service.createCase(WS, SKILL_REF, caseBody());
    // The host is required: without it there is no prompt to run the skill under.
    await expect(env.service.startRun(WS, SKILL_REF, {})).rejects.toMatchObject({
      statusCode: 400,
      details: { fields: { host_agent_id: expect.any(Array) } },
    });
    await expect(env.service.startRun(WS, SKILL_REF, { host_agent_id: 'nope' })).rejects.toEqual(hasStatus(400));
  });

  it('an unknown host agent, or one in another workspace, is 404', async () => {
    await env.service.createCase(WS, SKILL_REF, caseBody());
    env.moreAgents.current = [makeAgent({ id: HOST_ID, workspaceId: OTHER_WS })];
    await expect(env.service.startRun(WS, SKILL_REF, { host_agent_id: HOST_ID })).rejects.toEqual(hasStatus(404));
    await expect(env.service.startRun(WS, SKILL_REF, { host_agent_id: UNKNOWN_ID })).rejects.toEqual(hasStatus(404));
  });

  it('runs for a disabled skill and a disabled host (AC-68)', async () => {
    env.skill.current = makeSkill({ enabled: false });
    env.moreAgents.current = [makeAgent({ id: HOST_ID, enabled: false })];
    await env.service.createCase(WS, SKILL_REF, caseBody());
    // Enabled flags gate review runs, not eval runs.
    await expect(env.service.startRun(WS, SKILL_REF, { host_agent_id: HOST_ID })).resolves.toMatchObject({ status: 'queued' });
  });

  it('a skill single-case run holds one case and a second start is 409', async () => {
    const c = await env.service.createCase(WS, SKILL_REF, caseBody({ name: 'one' }));
    await env.service.createCase(WS, SKILL_REF, caseBody({ name: 'two' }));
    const { run_id } = await env.service.startRun(WS, SKILL_REF, { host_agent_id: AGENT_ID, case_id: c.id });
    // Only the chosen case is frozen; the active run blocks another start for the skill.
    expect(env.store.runs.get(run_id)).toMatchObject({ scope: 'single_case', progressTotal: 1 });
    await expect(env.service.startRun(WS, SKILL_REF, { host_agent_id: AGENT_ID })).rejects.toMatchObject({
      statusCode: 409,
      details: { active_run_id: run_id },
    });
  });

  it('a skill without cases is 400 for a full run, and an unknown field is 400', async () => {
    // The 0-case rule is the same as for agents; extra body fields are refused.
    await expect(env.service.startRun(WS, SKILL_REF, { host_agent_id: AGENT_ID })).rejects.toMatchObject({ statusCode: 400, message: 'No eval cases' });
    await expect(env.service.startRun(WS, SKILL_REF, { host_agent_id: AGENT_ID, x: 1 })).rejects.toEqual(hasStatus(400));
  });

  it('lists only the skill runs, newest first', async () => {
    await env.service.createCase(WS, SKILL_REF, caseBody());
    await env.service.createCase(WS, AGENT_REF, caseBody());
    const skillRun = await env.service.startRun(WS, SKILL_REF, { host_agent_id: AGENT_ID });
    await env.service.startRun(WS, AGENT_REF, {});
    // The agent's run is not part of the skill's history.
    expect((await env.service.listRuns(WS, SKILL_REF)).map((r) => r.id)).toEqual([skillRun.run_id]);
  });
});

describe('overview (AC-43, AC-56, AC-70)', () => {
  const OTHER_AGENT = '66666666-6666-4666-8666-666666666666';
  const agentRef = (id: string) => ({ kind: 'agent' as const, id });

  it('has one card per agent with cases; an agent without a counted run is n/a', async () => {
    env.moreAgents.current = [makeAgent({ id: OTHER_AGENT, name: 'No cases' })];
    await env.service.createCase(WS, AGENT_REF, caseBody());
    env.store.addRun({ ownerKind: 'agent', ownerId: AGENT_ID, scope: 'single_case', recall: 0.1 });
    const overview = await env.service.overview(WS);
    // The agent has a case and only a single-case run, so it gets a card with no metrics; the agent with no cases gets none.
    expect(overview.cards).toEqual([
      {
        agent_id: AGENT_ID,
        agent_name: 'Security Reviewer',
        provider: 'openai',
        model: 'gpt-4.1',
        last_counted_at: null,
        last_agent_version: null,
        last_passed: null,
        last_scored: null,
        recall: null,
        precision: null,
        citation_accuracy: null,
        sparkline: [],
      },
    ]);
  });

  it('shows the latest counted metrics and a sparkline of counted runs only', async () => {
    await env.service.createCase(WS, AGENT_REF, caseBody());
    env.store.addRun({ ownerKind: 'agent', ownerId: AGENT_ID, recall: 0.5, createdAt: new Date('2026-01-10T10:00:00Z') });
    env.store.addRun({ ownerKind: 'agent', ownerId: AGENT_ID, recall: 0.9, createdAt: new Date('2026-01-12T10:00:00Z') });
    env.store.addRun({ ownerKind: 'agent', ownerId: AGENT_ID, scope: 'single_case', recall: 0, createdAt: new Date('2026-01-13T10:00:00Z') });
    const [card] = (await env.service.overview(WS)).cards;
    // The single-case run is newer but never counts; the sparkline is oldest first.
    expect(card).toMatchObject({ recall: 0.9, last_counted_at: '2026-01-12T10:00:00.000Z' });
    expect(card?.sparkline.map((p) => p.recall)).toEqual([0.5, 0.9]);
  });

  it('lists the 20 newest agent-owned runs of both scopes, never skill runs, with agent names', async () => {
    await env.service.createCase(WS, AGENT_REF, caseBody());
    for (let i = 0; i < 22; i++) {
      env.store.addRun({
        ownerKind: 'agent',
        ownerId: AGENT_ID,
        scope: i % 2 === 0 ? 'full' : 'single_case',
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
      });
    }
    env.store.addRun({ ownerKind: 'skill', ownerId: SKILL_ID, createdAt: new Date('2026-01-14T00:00:00Z') });
    const { recent_runs } = await env.service.overview(WS);
    // 22 agent runs: the 20 newest remain, mixed scopes, agent named; the (newer) skill run is excluded.
    expect(recent_runs).toHaveLength(20);
    expect(recent_runs.every((r) => r.owner_kind === 'agent' && r.agent_name === 'Security Reviewer')).toBe(true);
    expect(new Set(recent_runs.map((r) => r.scope))).toEqual(new Set(['full', 'single_case']));
    expect(recent_runs[0]?.ran_at > (recent_runs[19]?.ran_at ?? '')).toBe(true);
  });

  it('sweeps interrupted runs of the workspace first', async () => {
    await env.service.createCase(WS, AGENT_REF, caseBody());
    const stuck = await env.service.startRun(WS, AGENT_REF, {});
    env.clock.advance(INTERRUPT_AFTER_MS + 1);
    const { recent_runs } = await env.service.overview(WS);
    // The stale queued run is shown as the interrupted failure it is.
    expect(recent_runs).toMatchObject([{ id: stuck.run_id, status: 'failed', error: 'interrupted' }]);
    expect(agentRef(AGENT_ID).id).toBe(AGENT_ID);
  });
});

describe('dashboard (AC-45, AC-48, AC-66)', () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, n, 9));

  it('rejects a bad range with 400 and an unknown agent with 404', async () => {
    // days must be a whole number of 1..365; ids are workspace-checked.
    await expect(env.service.dashboard(WS, AGENT_ID, { days: '0' })).rejects.toEqual(hasStatus(400));
    await expect(env.service.dashboard(WS, AGENT_ID, { days: '366' })).rejects.toEqual(hasStatus(400));
    await expect(env.service.dashboard(WS, AGENT_ID, { days: '7.5' })).rejects.toEqual(hasStatus(400));
    await expect(env.service.dashboard(OTHER_WS, AGENT_ID, {})).rejects.toEqual(hasStatus(404));
  });

  it('returns tiles, in-range trend, dataset changes and an alert compared outside the range', async () => {
    // Now is 15 Jan; a 7-day range starts 8 Jan.
    env.store.addRun({ ownerKind: 'agent', ownerId: AGENT_ID, agentVersion: 3, datasetVersion: 2, recall: 0.9, createdAt: day(1) });
    env.store.addRun({ ownerKind: 'agent', ownerId: AGENT_ID, agentVersion: 4, datasetVersion: 3, recall: 0.5, createdAt: day(9) });
    env.store.addRun({ ownerKind: 'agent', ownerId: AGENT_ID, agentVersion: 5, datasetVersion: 2, recall: 0.6, createdAt: day(12) });
    env.store.addRun({ ownerKind: 'agent', ownerId: AGENT_ID, scope: 'single_case', recall: 0, createdAt: day(13) });
    const dash = await env.service.dashboard(WS, AGENT_ID, { days: '7' });
    // The trend has the two counted runs of the range, with the dataset change between them.
    expect(dash.days).toBe(7);
    expect(dash.trend.map((p) => p.recall)).toEqual([0.5, 0.6]);
    expect(dash.dataset_changes).toEqual([{ index: 1, from: 3, to: 2 }]);
    // The tiles are the two newest counted runs, whatever the range.
    expect([dash.latest?.agent_version, dash.previous?.agent_version]).toEqual([5, 4]);
    // The alert compares v5 with the v3 run on the same dataset, which is outside the range.
    expect(dash.alerts).toMatchObject([{ metric: 'recall', drop_points: 30, agent_version: 5, previous_agent_version: 3, dataset_version: 2 }]);
  });

  it('defaults to 30 days and has empty tiles without counted runs', async () => {
    const dash = await env.service.dashboard(WS, AGENT_ID, {});
    // No runs: nothing to show, no alerts.
    expect(dash).toEqual({ agent_id: AGENT_ID, days: 30, latest: null, previous: null, trend: [], dataset_changes: [], alerts: [] });
  });
});

describe('runAll (AC-44)', () => {
  const ids = {
    ok1: '10000000-0000-4000-8000-000000000001',
    ok2: '10000000-0000-4000-8000-000000000002',
    off: '10000000-0000-4000-8000-000000000003',
    none: '10000000-0000-4000-8000-000000000004',
    many: '10000000-0000-4000-8000-000000000005',
    busy: '10000000-0000-4000-8000-000000000006',
  };
  const ref = (id: string) => ({ kind: 'agent' as const, id });

  async function setup() {
    env.agent.current = makeAgent({ id: ids.ok1, name: 'Ok one' });
    env.moreAgents.current = [
      makeAgent({ id: ids.ok2, name: 'Ok two' }),
      makeAgent({ id: ids.off, name: 'Off', enabled: false }),
      makeAgent({ id: ids.none, name: 'None' }),
      makeAgent({ id: ids.many, name: 'Many' }),
      makeAgent({ id: ids.busy, name: 'Busy' }),
    ];
    for (const id of [ids.ok1, ids.ok2, ids.off, ids.busy]) await env.service.createCase(WS, ref(id), caseBody());
    for (let i = 0; i <= MAX_CASES_PER_RUN; i++) await env.service.createCase(WS, ref(ids.many), caseBody({ name: `c${i}` }));
    return env.service.startRun(WS, ref(ids.busy), {});
  }

  it('starts every eligible agent at once and skips the rest with a reason', async () => {
    await setup();
    env.scheduled.length = 0;
    const res = await env.service.runAll(WS);
    // Two agents are eligible; both runs are queued and scheduled before either one executes.
    expect(res.started.map((s) => s.agent_id).sort()).toEqual([ids.ok1, ids.ok2]);
    expect(env.scheduled).toHaveLength(2);
    expect(env.llm.calls).toHaveLength(0);
    for (const s of res.started) expect(env.store.runs.get(s.run_id)).toMatchObject({ scope: 'full', status: 'queued', ownerId: s.agent_id });
    // Disabled, empty, over-limit and busy agents are skipped, each with its reason.
    const reasons = Object.fromEntries(res.skipped.map((k) => [k.agent_id, k.reason]));
    expect(reasons).toEqual({ [ids.off]: 'disabled', [ids.none]: 'no_cases', [ids.many]: 'too_many_cases', [ids.busy]: 'active_run' });
    expect(res.skipped.find((k) => k.agent_id === ids.off)?.agent_name).toBe('Off');
  });

  it('starts nothing when no agent is eligible', async () => {
    env.agent.current = makeAgent({ id: ids.none, name: 'None' });
    const res = await env.service.runAll(WS);
    // An empty workspace of cases is a valid, empty answer, not an error.
    expect(res).toEqual({ started: [], skipped: [{ agent_id: ids.none, agent_name: 'None', reason: 'no_cases' }] });
  });

  it('sweeps interrupted runs first, so a stale run does not block its agent', async () => {
    env.agent.current = makeAgent({ id: ids.ok1, name: 'Ok one' });
    await env.service.createCase(WS, ref(ids.ok1), caseBody());
    await env.service.startRun(WS, ref(ids.ok1), {});
    env.clock.advance(INTERRUPT_AFTER_MS + 1);
    const res = await env.service.runAll(WS);
    // The stuck run is failed by the sweep, so the agent is started again.
    expect(res.started.map((s) => s.agent_id)).toEqual([ids.ok1]);
  });
});
