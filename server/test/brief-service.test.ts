import { describe, it, expect } from 'vitest';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { ConfigError, ExternalServiceError } from '../src/platform/errors.js';
import { estimateTokens } from '../src/modules/_shared/helpers.js';
import { FlakyGitHubClient } from './helpers/intent-harness.js';
import {
  BRIEF_OUTPUT,
  HEAD,
  PR_ID,
  WS,
  briefPrompt,
  makeBriefHarness,
  makeDetail,
  makeIntentRecord,
  structuredCalls,
} from './helpers/brief-harness.js';

const OTHER_PR = '22222222-2222-4222-8222-222222222222';

describe('BriefService.get (AC-1, AC-13, AC-23)', () => {
  it('no brief yet: { brief: null, current_head_sha, stale: false } and no LLM, GitHub or detail call', async () => {
    const h = makeBriefHarness();
    const res = await h.service.get(WS, PR_ID);
    expect(res).toEqual({ brief: null, current_head_sha: HEAD, stale: false });
    expect(h.calls).toMatchObject({ pullDetail: 0, github: 0, blast: 0, smartDiff: 0, docs: 0 });
    expect(h.llm.calls).toHaveLength(0);
  });

  it('a stored brief for an older head is stale, and GET never regenerates it', async () => {
    const h = makeBriefHarness();
    await h.service.generate(WS, PR_ID);
    const callsBefore = h.llm.calls.length;
    expect((await h.service.get(WS, PR_ID)).stale).toBe(false);

    h.state.headSha = 'f'.repeat(12);
    const res = await h.service.get(WS, PR_ID);
    expect(res.stale).toBe(true);
    expect(res.current_head_sha).toBe('f'.repeat(12));
    expect(res.brief?.head_sha).toBe(HEAD);
    expect(h.llm.calls).toHaveLength(callsBefore);
  });

  it('an unknown pull is a 404 on both methods and makes no call', async () => {
    const h = makeBriefHarness();
    await expect(h.service.get(WS, OTHER_PR)).rejects.toMatchObject({ statusCode: 404 });
    await expect(h.service.generate(WS, OTHER_PR)).rejects.toMatchObject({ statusCode: 404 });
    await expect(h.service.get('other-ws', PR_ID)).rejects.toMatchObject({ statusCode: 404 });
    expect(h.llm.calls).toHaveLength(0);
    expect(h.calls.pullDetail).toBe(0);
  });
});

describe('BriefService.generate: happy path (AC-2, AC-3, AC-4, AC-22, AC-25)', () => {
  it('makes one structured call with the chosen model, stores and returns the record', async () => {
    const h = makeBriefHarness({ model: { provider: 'openrouter', model: 'acme/model-x' } });
    const res = await h.service.generate(WS, PR_ID);

    const calls = structuredCalls(h.llm);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req).toMatchObject({ model: 'acme/model-x', maxRetries: 0, maxTokens: 8000, schemaName: 'BriefModelOutput' });

    expect(res.stale).toBe(false);
    expect(res.current_head_sha).toBe(HEAD);
    expect(res.brief).toMatchObject({
      summary: BRIEF_OUTPUT.summary,
      head_sha: HEAD,
      provider: 'openrouter',
      model: 'acme/model-x',
      tokens_in: 100,
      tokens_out: 50,
      cost_usd: 0.001,
      dropped: { risks: 0, review_focus: 0 },
      generated_at: new Date(1_700_000_000_000).toISOString(),
    });
    expect(res.brief?.review_focus).toEqual(BRIEF_OUTPUT.review_focus);
    expect(h.repo.rows.get(PR_ID)).toEqual(res.brief);
  });

  it('a second generate replaces the first brief', async () => {
    const h = makeBriefHarness();
    await h.service.generate(WS, PR_ID);
    h.llm.calls.length = 0;
    (h.llm as unknown as { opts: { structured: unknown } }).opts.structured = { ...BRIEF_OUTPUT, summary: 'Second summary.' };
    const second = await h.service.generate(WS, PR_ID);
    expect(second.brief?.summary).toBe('Second summary.');
    expect(h.repo.rows.size).toBe(1);
    expect(h.repo.rows.get(PR_ID)?.summary).toBe('Second summary.');
    expect(h.repo.upserts).toBe(2);
  });

  it('a closed or merged PR still generates', async () => {
    for (const status of ['closed', 'merged'] as const) {
      const h = makeBriefHarness({ detail: makeDetail({ status }) });
      const res = await h.service.generate(WS, PR_ID);
      expect(res.brief?.summary).toBe(BRIEF_OUTPUT.summary);
    }
  });

  it('drops focus lines outside the hunks and counts them', async () => {
    const h = makeBriefHarness({
      output: {
        ...BRIEF_OUTPUT,
        review_focus: [
          { file: 'src/comments.ts', line: 3, reason: 'ok' },
          { file: 'src/comments.ts', line: 999, reason: 'invented line' },
          { file: 'src/ghost.ts', line: 1, reason: 'invented file' },
        ],
      },
    });
    const res = await h.service.generate(WS, PR_ID);
    expect(res.brief?.review_focus.map((f) => f.line)).toEqual([3]);
    expect(res.brief?.dropped.review_focus).toBe(2);
  });

  it('does not put patch body lines into the prompt, only ranges (AC-6)', async () => {
    const h = makeBriefHarness();
    await h.service.generate(WS, PR_ID);
    const { user } = briefPrompt(h.llm);
    expect(user).toContain('new-side ranges: +1,5');
    expect(user).not.toContain('const a = 1;');
  });
});

describe('BriefService.generate: failures (AC-4, AC-8, AC-24, SI5)', () => {
  it('a schema failure makes exactly one call and ends in a 502 with a fixed message', async () => {
    const h = makeBriefHarness({ output: { summary: 'RAW MODEL TEXT', risks: 'not an array' } });
    const err = await h.service.generate(WS, PR_ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err).toMatchObject({ statusCode: 502, message: 'Brief model call failed', details: undefined });
    expect(structuredCalls(h.llm)).toHaveLength(1);
    expect(h.repo.upserts).toBe(0);
    expect(JSON.stringify(h.logs)).not.toContain('RAW MODEL TEXT');
  });

  it('a provider error carrying raw model text is re-wrapped with no details, and the earlier brief is kept', async () => {
    const h = makeBriefHarness();
    const first = await h.service.generate(WS, PR_ID);
    h.llm.completeStructured = async () => {
      throw new ExternalServiceError('bad reply', { raw: 'LEAKED MODEL OUTPUT' });
    };
    const err = (await h.service.generate(WS, PR_ID).catch((e: unknown) => e)) as ExternalServiceError;
    expect(err).toMatchObject({ statusCode: 502, message: 'Brief model call failed', details: undefined });
    expect(JSON.stringify(err)).not.toContain('LEAKED');
    expect(h.repo.rows.get(PR_ID)).toEqual(first.brief);
    expect(h.repo.upserts).toBe(1);
  });

  it('an empty summary is a 502 and nothing is stored (SI5)', async () => {
    const h = makeBriefHarness({ output: { ...BRIEF_OUTPUT, summary: '   ' } });
    await expect(h.service.generate(WS, PR_ID)).rejects.toMatchObject({ statusCode: 502 });
    expect(h.repo.upserts).toBe(0);
  });

  it('a missing key (ConfigError) passes through, reads nothing and calls no model', async () => {
    const cfg = new ConfigError('No API key for openrouter');
    for (const h of [makeBriefHarness({ model: cfg }), makeBriefHarness({ llmError: cfg })]) {
      await expect(h.service.generate(WS, PR_ID)).rejects.toMatchObject({ code: 'config_error', statusCode: 500 });
      expect(h.calls.pullDetail).toBe(0);
      expect(h.llm.calls).toHaveLength(0);
      expect(h.repo.upserts).toBe(0);
    }
  });

  it('a ConfigError thrown by the model call itself also passes through', async () => {
    const h = makeBriefHarness();
    h.llm.completeStructured = async () => {
      throw new ConfigError('key revoked');
    };
    await expect(h.service.generate(WS, PR_ID)).rejects.toMatchObject({ code: 'config_error' });
    expect(h.repo.upserts).toBe(0);
  });
});

describe('BriefService.generate: single flight (AC-14)', () => {
  it('two concurrent generates for the same PR make one model call and share the result', async () => {
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const h = makeBriefHarness({ gate });
    const a = h.service.generate(WS, PR_ID);
    const b = h.service.generate(WS, PR_ID);
    await new Promise((r) => setTimeout(r, 10));
    open();
    const [ra, rb] = await Promise.all([a, b]);
    expect(structuredCalls(h.llm)).toHaveLength(1);
    expect(ra).toEqual(rb);
    expect(h.repo.upserts).toBe(1);

    await h.service.generate(WS, PR_ID); // lock released: a later click runs again
    expect(structuredCalls(h.llm)).toHaveLength(2);
  });

  it('the lock is released after a failure', async () => {
    const h = makeBriefHarness({ output: { nope: true } });
    await expect(h.service.generate(WS, PR_ID)).rejects.toMatchObject({ statusCode: 502 });
    await expect(h.service.generate(WS, PR_ID)).rejects.toMatchObject({ statusCode: 502 });
    expect(structuredCalls(h.llm)).toHaveLength(2);
  });
});

describe('BriefService.generate: budget (AC-5, AC-7, SI2)', () => {
  it('cuts docs first, stays within 8000 estimated tokens and flags the doc input', async () => {
    const docs = [
      { path: 'docs/a.md', content: 'a'.repeat(20_000) },
      { path: 'docs/b.md', content: 'b'.repeat(20_000) },
    ];
    const h = makeBriefHarness({ docs });
    const res = await h.service.generate(WS, PR_ID);
    const { system, user } = briefPrompt(h.llm);
    expect(estimateTokens(`${system}\n${user}`)).toBeLessThanOrEqual(8000);
    const docInputs = res.brief!.inputs.filter((i) => i.kind === 'doc');
    expect(docInputs.map((i) => i.ref)).toEqual(['docs/a.md', 'docs/b.md']);
    expect(docInputs.find((i) => i.ref === 'docs/b.md')).toMatchObject({ truncated: true, dropped: true });
    expect(docInputs.find((i) => i.ref === 'docs/a.md')).toMatchObject({ truncated: false, dropped: false });
    expect(res.brief!.inputs.find((i) => i.kind === 'files')).toMatchObject({ dropped: false });
  });

  it('records no input content, only kinds, refs and sizes', async () => {
    const h = makeBriefHarness({ docs: [{ path: 'docs/a.md', content: 'TOP-SECRET-DOC' }] });
    const res = await h.service.generate(WS, PR_ID);
    expect(JSON.stringify(res.brief)).not.toContain('TOP-SECRET-DOC');
  });

  it('answers 422 and makes no model call when the unreducible prompt is still over budget', async () => {
    const h = makeBriefHarness({ intent: makeIntentRecord({ intent: 'x'.repeat(40_000) }) });
    await expect(h.service.generate(WS, PR_ID)).rejects.toMatchObject({ statusCode: 422, code: 'validation_error' });
    expect(h.llm.calls).toHaveLength(0);
    expect(h.repo.upserts).toBe(0);
  });
});

describe('BriefService.generate: intent (AC-16, Q6)', () => {
  it('no stored intent: records intent/not_derived and never derives', async () => {
    const h = makeBriefHarness();
    const res = await h.service.generate(WS, PR_ID);
    expect(res.brief?.missing).toContainEqual({ input: 'intent', reason: 'not_derived' });
    expect(res.brief?.inputs.some((i) => i.kind === 'intent')).toBe(false);
    expect(structuredCalls(h.llm)).toHaveLength(1);
  });

  it('a stale stored intent is still used, labelled stale, and not recorded as missing', async () => {
    const h = makeBriefHarness({ intent: makeIntentRecord({ head_sha: 'oldsha1' }) });
    const res = await h.service.generate(WS, PR_ID);
    expect(briefPrompt(h.llm).user).toContain('derived at oldsha1, stale');
    expect(res.brief?.inputs.some((i) => i.kind === 'intent')).toBe(true);
    expect(res.brief?.missing.some((m) => m.input === 'intent')).toBe(false);
  });
});

describe('BriefService.generate: blast radius (AC-10, AC-17, SI4)', () => {
  const blast = {
    degraded: false,
    reason: null,
    summary: 'wide',
    changed_symbols: [{ name: 'limit', file: 'src/comments.ts' }],
    downstream: [
      {
        symbol: 'limit',
        callers: Array.from({ length: 15 }, (_, i) => ({ name: `c${i}`, file: `src/caller${i}.ts`, line: i + 1 })),
      },
    ],
  };

  it('keeps a risk ref to a caller file the prompt cap cut out, because validation uses the full answer', async () => {
    const h = makeBriefHarness({
      blast,
      output: {
        ...BRIEF_OUTPUT,
        risks: [
          {
            ...BRIEF_OUTPUT.risks[0]!,
            refs: [{ file: 'src/caller14.ts', line_start: null, line_end: null }],
          },
        ],
      },
    });
    const res = await h.service.generate(WS, PR_ID);
    expect(briefPrompt(h.llm).user).not.toContain('src/caller14.ts'); // capped at 10 per symbol
    expect(res.brief?.risks).toHaveLength(1);
    expect(res.brief?.risks[0]!.refs).toEqual([{ file: 'src/caller14.ts' }]);
  });

  it('records a degraded reason but still uses the data', async () => {
    const h = makeBriefHarness({ blast: { ...blast, degraded: true, reason: 'index_partial' } });
    const res = await h.service.generate(WS, PR_ID);
    expect(res.brief?.missing).toContainEqual({ input: 'blast', reason: 'index_partial' });
    expect(briefPrompt(h.llm).user).toContain('src/caller0.ts:1');
  });

  it('a degraded answer without a reason is no_data, and a failing blast call does not fail the brief', async () => {
    const a = await makeBriefHarness({ blast: { ...blast, degraded: true, reason: null } }).service.generate(WS, PR_ID);
    expect(a.brief?.missing).toContainEqual({ input: 'blast', reason: 'no_data' });
    const b = await makeBriefHarness({ blast: new Error('index down') }).service.generate(WS, PR_ID);
    expect(b.brief?.missing).toContainEqual({ input: 'blast', reason: 'no_data' });
  });

  it('a failing smart diff only drops roles and finding lines', async () => {
    const h = makeBriefHarness({ smartDiff: new Error('no smart diff') });
    const res = await h.service.generate(WS, PR_ID);
    expect(res.brief?.summary).toBe(BRIEF_OUTPUT.summary);
  });
});

describe('BriefService.generate: docs (AC-18)', () => {
  it('an unreadable clone is recorded as docs/no_clone and the brief still succeeds', async () => {
    const h = makeBriefHarness({ docs: new Error('cannot read origin/main') });
    const res = await h.service.generate(WS, PR_ID);
    expect(res.brief?.missing).toContainEqual({ input: 'docs', reason: 'no_clone' });
  });

  it('readable docs go into the prompt and the inputs', async () => {
    const h = makeBriefHarness({ docs: [{ path: 'docs/guide.md', content: 'Guide text' }] });
    const res = await h.service.generate(WS, PR_ID);
    expect(briefPrompt(h.llm).user).toContain('Guide text');
    expect(res.brief?.inputs).toContainEqual(expect.objectContaining({ kind: 'doc', ref: 'docs/guide.md' }));
  });
});

describe('BriefService.generate: linked issues (AC-19, AC-20)', () => {
  it('records no_token / not_found / timeout / unreachable and never invents the issue', async () => {
    const detail = makeDetail({ body: 'Fixes #77. Also #78 and #79 and #80.' });
    const github = new FlakyGitHubClient({
      77: { status: 404 },
      78: new Error('request timed out'),
      79: new Error('ECONNRESET'),
    });
    const h = makeBriefHarness({ detail, github });
    const res = await h.service.generate(WS, PR_ID);
    expect(res.brief?.missing).toEqual(
      expect.arrayContaining([
        { input: 'issue', ref: '#77', reason: 'not_found' },
        { input: 'issue', ref: '#78', reason: 'timeout' },
        { input: 'issue', ref: '#79', reason: 'unreachable' },
      ]),
    );
    expect(res.brief?.inputs.filter((i) => i.kind === 'issue')).toEqual([]);
    expect(github.fetched).toEqual([77, 78, 79]);

    const noToken = makeBriefHarness({ detail, githubError: new Error('no token') });
    const res2 = await noToken.service.generate(WS, PR_ID);
    expect(res2.brief?.missing.filter((m) => m.reason === 'no_token').map((m) => m.ref)).toEqual([
      '#77',
      '#78',
      '#79',
    ]);
  });

  it('reads at most 3 same-repo issues, caps each body at 10,000 chars, and records a foreign repo ref as missing', async () => {
    class BigIssue extends MockGitHubClient {
      fetched: number[] = [];
      override async getIssue(_r: never, n: number) {
        this.fetched.push(n);
        return { number: n, title: `Issue ${n}`, body: 'z'.repeat(15_000), state: 'open' as const };
      }
    }
    const github = new BigIssue();
    const detail = makeDetail({ body: 'Fixes #1, #2, #3, #4 and other/repo#9' });
    const h = makeBriefHarness({ detail, github });
    const res = await h.service.generate(WS, PR_ID);
    expect(github.fetched).toEqual([1, 2, 3]);
    expect(res.brief?.missing).toContainEqual({ input: 'issue', ref: 'other/repo#9', reason: 'path_not_allowlisted' });
    const { user } = briefPrompt(h.llm);
    expect(user).toContain('Issue 1');
    expect(user).not.toContain('z'.repeat(10_001));
  });
});

describe('BriefService.generate: log (AC-21)', () => {
  it('writes one info line with ids, numbers and kinds, never text', async () => {
    const h = makeBriefHarness({
      detail: makeDetail({ title: 'UNIQUE-TITLE-TEXT', body: 'UNIQUE-BODY-TEXT with a real description of the change.' }),
      docs: [{ path: 'docs/a.md', content: 'UNIQUE-DOC-TEXT' }],
    });
    await h.service.generate(WS, PR_ID);
    const info = h.logs.filter((l) => l.level === 'info');
    expect(info).toHaveLength(1);
    expect(info[0]!.obj).toMatchObject({ prId: PR_ID, headSha: HEAD, feature: 'risk_brief', attempts: 1 });
    const text = JSON.stringify(h.logs);
    for (const secret of ['UNIQUE-TITLE-TEXT', 'UNIQUE-BODY-TEXT', 'UNIQUE-DOC-TEXT', BRIEF_OUTPUT.summary]) {
      expect(text).not.toContain(secret);
    }
  });
});
