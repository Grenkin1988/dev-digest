import { describe, it, expect } from 'vitest';
import type { LLMProvider, StructuredRequest, StructuredResult, UnifiedDiff } from '@devdigest/shared';
import { MockLLMProvider, MockGitClient } from '../../server/src/adapters/mocks.js';
import {
  reviewPullRequest,
  StructuredOutputError,
  REVIEW_TRUNCATION_HINT,
  REVIEW_MAX_OUTPUT_TOKENS,
  REASONING_RUNAWAY_RATIO,
  REVIEW_REASONING_OFF,
  reviewReasoningRunawayHint,
  type OpenRouterStructuredRequest,
  type ReviewEvent,
} from '../src/index.js';

/**
 * Engine-level test for reviewPullRequest (the core lifted out of the server's
 * runOneAgent). Uses the server's mock LLM + git so we exercise the real
 * assemble → completeStructured → reduce → grounding pipeline with no DB/SSE.
 */
describe('reviewPullRequest (engine)', () => {
  // One grounded finding (line 11 is in the MockGitClient diff) + one
  // hallucinated finding (line 999) the grounding gate must drop.
  const fixture = {
    verdict: 'request_changes',
    summary: 'secret key committed',
    score: 38,
    findings: [
      {
        id: 'f1',
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded Stripe secret key',
        file: 'src/config.ts',
        start_line: 11,
        end_line: 11,
        rationale: 'sk_live in diff',
        confidence: 0.98,
        kind: 'finding',
      },
      {
        id: 'f-hallucinated',
        severity: 'WARNING',
        category: 'bug',
        title: 'phantom finding on a line not in the diff',
        file: 'src/config.ts',
        start_line: 999,
        end_line: 999,
        rationale: 'not real',
        confidence: 0.3,
        kind: 'finding',
      },
    ],
  };

  it('single-pass: assembles, grounds, drops the hallucinated finding', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    const diff = await new MockGitClient().diff();

    const events: string[] = [];
    const outcome = await reviewPullRequest({
      systemPrompt: 'security reviewer',
      model: 'gpt-4.1',
      diff,
      llm,
      task: 'Review PR #482',
      onEvent: (e) => events.push(e.msg),
    });

    expect(outcome.mode).toBe('single-pass');
    expect(outcome.grounding).toBe('1/2 passed');
    expect(outcome.review.findings).toHaveLength(1);
    expect(outcome.review.findings[0]!.start_line).toBe(11);
    expect(outcome.dropped).toHaveLength(1);
    // Score is derived from the SURVIVING findings, not the model's self-reported
    // 38: one CRITICAL remains after grounding ⇒ 100 − 35 = 65.
    expect(outcome.review.score).toBe(65);
    // progress is surfaced (server bridges this onto SSE; runner logs it)
    expect(events.some((m) => m.includes('Citation grounding'))).toBe(true);
  });

  it('score is deterministic from findings: a clean approve scores 100', async () => {
    // Model "approves" but reports a nonsense low score (the cheap-model bug).
    // The engine must ignore that and score the zero findings as a perfect 100.
    const clean = { verdict: 'approve', summary: 'looks good', score: 10, findings: [] };
    const llm = new MockLLMProvider('openai', { structured: clean });
    const diff = await new MockGitClient().diff();

    const outcome = await reviewPullRequest({
      systemPrompt: 'security reviewer',
      model: 'deepseek/deepseek-v4-flash',
      diff,
      llm,
      task: 'Review PR #5',
    });

    expect(outcome.review.findings).toHaveLength(0);
    expect(outcome.review.score).toBe(100);
  });

  it('checkCancelled throwing aborts before the LLM call', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    const diff = await new MockGitClient().diff();
    await expect(
      reviewPullRequest({
        systemPrompt: 's',
        model: 'gpt-4.1',
        diff,
        llm,
        checkCancelled: () => {
          throw new Error('cancelled');
        },
      }),
    ).rejects.toThrow('cancelled');
  });

  it('forwards sessionId to every LLM call (OpenRouter session grouping)', async () => {
    const seen: (string | undefined)[] = [];
    const recorder: LLMProvider = {
      id: 'openrouter',
      async completeStructured<T>(req): Promise<StructuredResult<T>> {
        seen.push(req.sessionId);
        return {
          data: fixture as unknown as T,
          model: req.model,
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
          raw: '',
          attempts: 1,
        };
      },
      async listModels() {
        return [];
      },
      async complete() {
        throw new Error('not used');
      },
      async embed() {
        return [];
      },
    };
    const diff = await new MockGitClient().diff();
    await reviewPullRequest({ systemPrompt: 's', model: 'm', diff, llm: recorder, sessionId: 'sess-abc' });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s === 'sess-abc')).toBe(true);
  });
});

/**
 * Map-reduce batching: 7 files x 10 lines with a 20-line chunk budget gives 4
 * chunks: [f1,f2] [f3,f4] [f5,f6] [f7]. A local fake LLMProvider (no network)
 * answers per chunk, identified by the first `diff --git` path in the prompt.
 */
describe('reviewPullRequest (map-reduce batching)', () => {
  const LABELS = [
    'files 1-2: f1.ts, f2.ts',
    'files 3-4: f3.ts, f4.ts',
    'files 5-6: f5.ts, f6.ts',
    'file 7: f7.ts',
  ];

  function makeDiff(count: number, linesPerFile: number): UnifiedDiff {
    const paths = Array.from({ length: count }, (_, i) => `f${i + 1}.ts`);
    const raw = paths
      .map((p) =>
        [
          `diff --git a/${p} b/${p}`,
          `--- a/${p}`,
          `+++ b/${p}`,
          `@@ -0,0 +1,${linesPerFile} @@`,
          ...Array.from({ length: linesPerFile }, (_, i) => `+line ${i + 1}`),
        ].join('\n'),
      )
      .join('\n');
    return {
      raw,
      files: paths.map((path) => ({
        path,
        additions: linesPerFile,
        deletions: 0,
        hunks: [
          {
            file: path,
            oldStart: 0,
            oldLines: 0,
            newStart: 1,
            newLines: linesPerFile,
            newLineNumbers: Array.from({ length: linesPerFile }, (_, i) => i + 1),
          },
        ],
      })),
    };
  }

  /** Chunk index (0-based) of a request, from the first file path in its prompt. */
  function chunkOf(req: StructuredRequest<unknown>): number {
    const text = req.messages.map((m) => m.content).join('\n');
    const m = /diff --git a\/f(\d+)\.ts/.exec(text);
    if (!m) throw new Error('no diff path in prompt');
    return Math.floor((Number(m[1]) - 1) / 2);
  }

  interface ChunkReply {
    tokensIn?: number;
    tokensOut?: number;
    costUsd?: number | null;
  }

  /** Fake provider: `behave(k)` may delay (promise) or throw before the reply. */
  function fakeLlm(behave: (k: number) => Promise<ChunkReply | void> | ChunkReply | void) {
    const started: number[] = [];
    const llm: LLMProvider = {
      id: 'openrouter',
      async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
        const k = chunkOf(req);
        started.push(k);
        const r = (await behave(k)) ?? {};
        const data = {
          verdict: 'comment',
          summary: `s${k}`,
          score: 50,
          findings: [
            {
              id: `c${k}`,
              severity: 'WARNING',
              category: 'bug',
              title: `finding of chunk ${k}`,
              file: `f${2 * k + 1}.ts`,
              start_line: 1,
              end_line: 1,
              rationale: 'r',
              confidence: 0.9,
              kind: 'finding',
            },
          ],
        };
        return {
          data: data as unknown as T,
          model: req.model,
          tokensIn: r.tokensIn ?? 10,
          tokensOut: r.tokensOut ?? 1,
          costUsd: r.costUsd === undefined ? 0.1 : r.costUsd,
          raw: `raw-${k}`,
          attempts: 1,
        };
      },
      async listModels() {
        return [];
      },
      async complete() {
        throw new Error('not used');
      },
      async embed() {
        return [];
      },
    };
    return { llm, started };
  }

  const base = {
    systemPrompt: 's',
    model: 'm',
    strategy: 'map-reduce' as const,
    mapChunkMaxLines: 20,
  };
  const tick = () => new Promise<void>((r) => setTimeout(r, 0));
  async function waitFor(cond: () => boolean): Promise<void> {
    for (let i = 0; i < 100 && !cond(); i++) await tick();
    expect(cond()).toBe(true);
  }

  it('makes one call per chunk (not per file) and reports chunk labels in order', async () => {
    const { llm, started } = fakeLlm(() => undefined);
    const outcome = await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm });
    expect(outcome.mode).toBe('map-reduce');
    expect(started).toHaveLength(4);
    expect(outcome.chunks.map((c) => c.label)).toEqual(LABELS);
    expect(outcome.review.findings.map((f) => f.id)).toEqual(['c0', 'c1', 'c2', 'c3']);
  });

  it('reduces partials and raws in chunk order even when chunks finish out of order', async () => {
    const gates = new Map<number, () => void>();
    const { llm, started } = fakeLlm(
      (k) => new Promise<void>((resolve) => gates.set(k, resolve)),
    );
    const run = reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm, mapConcurrency: 3 });
    await waitFor(() => started.length === 3);
    expect(started).toEqual([0, 1, 2]);
    gates.get(2)!();
    await waitFor(() => started.length === 4); // the freed slot starts chunk 3
    gates.get(3)!();
    gates.get(1)!();
    await tick();
    gates.get(0)!();
    const outcome = await run;
    expect(outcome.review.findings.map((f) => f.id)).toEqual(['c0', 'c1', 'c2', 'c3']);
    expect(outcome.raw).toBe(['raw-0', 'raw-1', 'raw-2', 'raw-3'].join('\n---\n'));
    expect(outcome.chunks.map((c) => c.label)).toEqual(LABELS);
  });

  it('never runs more than mapConcurrency chunks at once', async () => {
    let inFlight = 0;
    let peak = 0;
    const { llm } = fakeLlm(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await tick();
      inFlight--;
    });
    await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm, mapConcurrency: 2 });
    expect(peak).toBe(2);
  });

  it('sums tokens and cost across chunks', async () => {
    const { llm } = fakeLlm((k) => ({ tokensIn: 10 * (k + 1), tokensOut: k + 1, costUsd: 0.25 }));
    const outcome = await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm });
    expect(outcome.tokensIn).toBe(100);
    expect(outcome.tokensOut).toBe(10);
    expect(outcome.costUsd).toBeCloseTo(1);
  });

  it('one null chunk cost makes the total cost null ("no data")', async () => {
    const { llm } = fakeLlm((k) => ({ costUsd: k === 2 ? null : 0.1 }));
    const outcome = await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm });
    expect(outcome.costUsd).toBeNull();
    expect(outcome.tokensIn).toBe(40);
  });

  it('prefixes per-chunk events with [k/N] and announces the plan', async () => {
    const { llm } = fakeLlm(() => undefined);
    const events: ReviewEvent[] = [];
    await reviewPullRequest({
      ...base,
      diff: makeDiff(7, 10),
      llm,
      mapConcurrency: 1,
      onEvent: (e) => events.push(e),
    });
    const msgs = events.map((e) => e.msg);
    expect(msgs[0]).toBe('Large diff → map-reduce: 7 files in 4 chunks (up to 1 in parallel)');
    LABELS.forEach((label, i) => {
      expect(msgs).toContain(`map [${i + 1}/4]: reviewing ${label}`);
      expect(msgs).toContain(`map [${i + 1}/4] ${label}: 1 candidate finding(s)`);
    });
    const tool = events.find((e) => e.kind === 'tool');
    expect(tool?.data).toEqual({ file: LABELS[0], chunk: 1, of: 4 });
  });

  it('checkCancelled throwing after k chunks stops new chunks and rejects with the cancel error', async () => {
    const { llm, started } = fakeLlm(() => undefined);
    const cancelled = new Error('cancelled by user');
    let checks = 0;
    await expect(
      reviewPullRequest({
        ...base,
        diff: makeDiff(7, 10),
        llm,
        mapConcurrency: 1,
        checkCancelled: () => {
          if (++checks > 2) throw cancelled;
        },
      }),
    ).rejects.toBe(cancelled);
    expect(started).toEqual([0, 1]);
  });

  it('cancel at concurrency 3: in-flight chunks settle, no new chunk starts, calls <= k + concurrency - 1', async () => {
    // 14 files x 10 lines, 20-line budget -> 7 chunks.
    const gates = new Map<number, () => void>();
    const { llm, started } = fakeLlm((k) => new Promise<void>((resolve) => gates.set(k, resolve)));
    const cancelled = new Error('cancelled by user');
    let checks = 0;
    const CANCEL_AT = 5; // the 5th checkpoint throws, so k = 4 checks passed
    const run = reviewPullRequest({
      ...base,
      diff: makeDiff(14, 10),
      llm,
      mapConcurrency: 3,
      checkCancelled: () => {
        if (++checks >= CANCEL_AT) throw cancelled;
      },
    }).catch((e: unknown) => e);

    await waitFor(() => started.length === 3); // chunks 0, 1, 2 in flight
    gates.get(0)!();
    await waitFor(() => started.length === 4); // freed slot starts chunk 3 (4th check)
    gates.get(1)!(); // next check (5th) throws: no chunk 4
    await tick();
    gates.get(2)!();
    gates.get(3)!();

    expect(await run).toBe(cancelled);
    expect(started).toEqual([0, 1, 2, 3]);
    expect(started.length).toBeLessThanOrEqual(CANCEL_AT - 1 + 3 - 1);
  });

  it('concurrent chunk failures: the lowest-index error wins regardless of which fails first', async () => {
    const failureOf = (k: number) =>
      new StructuredOutputError('OpenRouter', {
        schemaName: 'Review',
        attempts: 1,
        issues: `- chunk ${k} invalid`,
        finishReason: 'stop',
        tokensIn: 5,
        tokensOut: 1,
        costUsd: 0.1,
        raw: `bad-${k}`,
      });
    const gates = new Map<number, () => void>();
    const { llm, started } = fakeLlm(async (k) => {
      await new Promise<void>((resolve) => gates.set(k, resolve));
      if (k === 1 || k === 2) throw failureOf(k);
    });
    const run = reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm, mapConcurrency: 3 }).catch(
      (e: unknown) => e,
    );
    await waitFor(() => started.length === 3);
    gates.get(2)!(); // chunk 2 fails first
    await tick();
    gates.get(1)!(); // then chunk 1
    await tick();
    gates.get(0)!(); // chunk 0 succeeds
    const err = await run;
    expect(err).toBeInstanceOf(StructuredOutputError);
    expect((err as StructuredOutputError).message).toContain('chunk 1 invalid');
    expect(started).toEqual([0, 1, 2]); // nothing starts after the first error
  });

  it("a chunk throwing StructuredOutputError rejects with one that includes the completed chunks' spend", async () => {
    const failure = new StructuredOutputError('OpenRouter', {
      schemaName: 'Review',
      attempts: 3,
      issues: '- verdict: Required',
      finishReason: 'stop',
      tokensIn: 7,
      tokensOut: 3,
      costUsd: 0.2,
      raw: 'partial',
    });
    const { llm, started } = fakeLlm((k) => {
      if (k === 1) throw failure;
    });
    const err = await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm, mapConcurrency: 1 }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(StructuredOutputError);
    const e = err as StructuredOutputError;
    expect(started).toEqual([0, 1]); // no chunk starts after the failure
    expect(e.tokensIn).toBe(7 + 10); // failed chunk + completed chunk 0
    expect(e.tokensOut).toBe(3 + 1);
    expect(e.costUsd).toBeCloseTo(0.3);
    expect(e.message).not.toContain(REVIEW_TRUNCATION_HINT);
  });

  it('a truncated (length) chunk failure carries the truncation hint', async () => {
    const failure = new StructuredOutputError('OpenRouter', {
      schemaName: 'Review',
      attempts: 1,
      issues: '- x',
      finishReason: 'length',
      tokensIn: 1,
      tokensOut: 1,
      costUsd: null,
      raw: '',
    });
    const { llm } = fakeLlm((k) => {
      if (k === 0) throw failure;
    });
    const e = (await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm }).catch(
      (x: unknown) => x,
    )) as StructuredOutputError;
    expect(e).toBeInstanceOf(StructuredOutputError);
    expect(e.message).toContain(REVIEW_TRUNCATION_HINT);
  });

  it('single-pass: a length failure makes exactly one call and carries the hint', async () => {
    const failure = new StructuredOutputError('OpenRouter', {
      schemaName: 'Review',
      attempts: 1,
      issues: '- Output was not valid JSON',
      finishReason: 'length',
      tokensIn: 100,
      tokensOut: 10,
      costUsd: 0.05,
      raw: '{"verdict":',
    });
    const { llm, started } = fakeLlm(() => {
      throw failure;
    });
    const err = await reviewPullRequest({
      ...base,
      strategy: 'single-pass',
      diff: makeDiff(7, 10),
      llm,
    }).catch((e: unknown) => e);
    expect(started).toHaveLength(1);
    expect(err).toBeInstanceOf(StructuredOutputError);
    const e = err as StructuredOutputError;
    expect(e.message).toContain(REVIEW_TRUNCATION_HINT);
    expect(e.finishReason).toBe('length');
    expect(e.tokensIn).toBe(100);
    expect(e.costUsd).toBeCloseTo(0.05);
  });

  it('single-pass events keep the un-prefixed wording', async () => {
    const { llm } = fakeLlm(() => undefined);
    const msgs: string[] = [];
    await reviewPullRequest({
      ...base,
      strategy: 'single-pass',
      diff: makeDiff(2, 10),
      llm,
      onEvent: (e) => msgs.push(e.msg),
    });
    expect(msgs).toContain('Reviewing 2 changed file(s) in one pass');
    expect(msgs.some((m) => m.includes('[1/1]'))).toBe(false);
  });

  describe('output cap and reasoning guard', () => {
    interface Call {
      k: number;
      n: number; // 1-based call number for this chunk
      req: OpenRouterStructuredRequest<unknown>;
    }
    interface Reply {
      tokensIn?: number;
      tokensOut?: number;
      costUsd?: number | null;
      reasoningTokens?: number | null;
    }

    /** Fake provider with a chosen id; `behave` may return spend (with reasoning) or throw. */
    function scripted(id: 'openrouter' | 'openai', behave: (c: Call) => Reply | void) {
      const calls: Call[] = [];
      const perChunk = new Map<number, number>();
      const llm: LLMProvider = {
        id,
        async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
          const k = chunkOf(req);
          const n = (perChunk.get(k) ?? 0) + 1;
          perChunk.set(k, n);
          const call: Call = { k, n, req: req as OpenRouterStructuredRequest<unknown> };
          calls.push(call);
          const r = behave(call) ?? {};
          const data = {
            verdict: 'comment',
            summary: `s${k}`,
            score: 50,
            findings: [],
          };
          const res = {
            data: data as unknown as T,
            model: req.model,
            tokensIn: r.tokensIn ?? 10,
            tokensOut: r.tokensOut ?? 1,
            costUsd: r.costUsd === undefined ? 0.1 : r.costUsd,
            raw: `raw-${k}`,
            attempts: 1,
            ...(r.reasoningTokens === undefined ? {} : { reasoningTokens: r.reasoningTokens }),
          };
          return res;
        },
        async listModels() {
          return [];
        },
        async complete() {
          throw new Error('not used');
        },
        async embed() {
          return [];
        },
      };
      return { llm, calls };
    }

    const lengthFailure = (
      tokensIn: number,
      tokensOut: number,
      reasoningTokens: number | null,
      costUsd: number | null = 0.1,
    ) =>
      new StructuredOutputError('OpenRouter', {
        schemaName: 'Review',
        attempts: 1,
        issues: '- Output was not valid JSON',
        finishReason: 'length',
        tokensIn,
        tokensOut,
        costUsd,
        reasoningTokens,
        raw: '{"verdict":',
      });

    it('an openrouter id gets maxTokens REVIEW_MAX_OUTPUT_TOKENS on every call', async () => {
      const { llm, calls } = scripted('openrouter', () => undefined);
      await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm });
      expect(calls).toHaveLength(4);
      expect(calls.every((c) => c.req.maxTokens === REVIEW_MAX_OUTPUT_TOKENS)).toBe(true);
      expect(REVIEW_MAX_OUTPUT_TOKENS).toBe(32_768);
    });

    it('other provider ids get no maxTokens', async () => {
      const { llm, calls } = scripted('openai', () => undefined);
      await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm });
      expect(calls).toHaveLength(4);
      expect(calls.every((c) => !('maxTokens' in c.req))).toBe(true);
    });

    it('maxOutputTokens reaches any provider and is clamped to an integer >= 1', async () => {
      for (const [override, expected] of [
        [1000, 1000],
        [2.7, 2],
        [0, 1],
        [-5, 1],
      ] as const) {
        const { llm, calls } = scripted('openai', () => undefined);
        await reviewPullRequest({ ...base, diff: makeDiff(3, 10), llm, maxOutputTokens: override });
        expect(calls.length).toBeGreaterThan(0);
        expect(calls.every((c) => c.req.maxTokens === expected)).toBe(true);
      }
      const { llm, calls } = scripted('openrouter', () => undefined);
      await reviewPullRequest({ ...base, diff: makeDiff(3, 10), llm, maxOutputTokens: 1000 });
      expect(calls.every((c) => c.req.maxTokens === 1000)).toBe(true);
    });

    it('sums reasoningTokens across chunks; all-null gives null', async () => {
      const summed = scripted('openrouter', ({ k }) => ({ reasoningTokens: k === 3 ? null : k + 1 }));
      const outcome = await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm: summed.llm });
      expect(outcome.reasoningTokens).toBe(1 + 2 + 3);

      const none = scripted('openrouter', () => undefined);
      const o2 = await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm: none.llm });
      expect(o2.reasoningTokens).toBeNull();
    });

    it("a chunk failure folds the completed chunks' reasoning tokens into the error", async () => {
      const failure = new StructuredOutputError('OpenRouter', {
        schemaName: 'Review',
        attempts: 3,
        issues: '- verdict: Required',
        finishReason: 'stop',
        tokensIn: 7,
        tokensOut: 3,
        costUsd: 0.2,
        reasoningTokens: 4,
        raw: 'partial',
      });
      const { llm } = scripted('openrouter', ({ k }) => {
        if (k === 1) throw failure;
        return { reasoningTokens: 6 };
      });
      const e = (await reviewPullRequest({ ...base, diff: makeDiff(7, 10), llm, mapConcurrency: 1 }).catch(
        (x: unknown) => x,
      )) as StructuredOutputError;
      expect(e).toBeInstanceOf(StructuredOutputError);
      expect(e.reasoningTokens).toBe(4 + 6);
    });

    it('a runaway length failure retries once with reasoning off, then fails with the runaway hint and both attempts folded', async () => {
      const { llm, calls } = scripted('openrouter', ({ n }) => {
        throw n === 1 ? lengthFailure(100, 100, 95, 0.1) : lengthFailure(60, 40, 38, 0.05);
      });
      const e = (await reviewPullRequest({
        ...base,
        strategy: 'single-pass',
        diff: makeDiff(2, 10),
        llm,
      }).catch((x: unknown) => x)) as StructuredOutputError;
      expect(calls).toHaveLength(2);
      expect(calls[0]!.req.reasoning).toBeUndefined();
      expect(calls[1]!.req.reasoning).toEqual(REVIEW_REASONING_OFF);
      expect(calls[1]!.req.reasoning?.effort).toBe('none');
      expect(calls[1]!.req.maxTokens).toBe(REVIEW_MAX_OUTPUT_TOKENS);
      expect(e).toBeInstanceOf(StructuredOutputError);
      expect(e.tokensIn).toBe(160);
      expect(e.tokensOut).toBe(140);
      expect(e.reasoningTokens).toBe(133);
      expect(e.costUsd).toBeCloseTo(0.15);
      // The hint quotes the FIRST (runaway) attempt, not the folded totals.
      expect(e.message).toContain(reviewReasoningRunawayHint(95, 100));
      expect(e.message).not.toContain(REVIEW_TRUNCATION_HINT);
    });

    it('runaway first attempt + low-reasoning truncated retry still gets the runaway hint (decided from attempt 1)', async () => {
      // Folded ratio would be (95+0)/(100+100) = 0.475 < REASONING_RUNAWAY_RATIO.
      const { llm, calls } = scripted('openrouter', ({ n }) => {
        throw n === 1 ? lengthFailure(100, 100, 95, 0.1) : lengthFailure(60, 100, 0, 0.05);
      });
      const e = (await reviewPullRequest({
        ...base,
        strategy: 'single-pass',
        diff: makeDiff(2, 10),
        llm,
      }).catch((x: unknown) => x)) as StructuredOutputError;
      expect(calls).toHaveLength(2);
      expect(e).toBeInstanceOf(StructuredOutputError);
      expect(e.reasoningTokens).toBe(95);
      expect(e.tokensOut).toBe(200);
      expect(e.message).toContain(reviewReasoningRunawayHint(95, 100));
      expect(e.message).not.toContain(REVIEW_TRUNCATION_HINT);
      // the hint is added once, not twice
      expect(e.message.split('hidden reasoning').length - 1).toBe(1);
    });

    it('a successful retry folds both attempts into the outcome and emits the retry event', async () => {
      const { llm, calls } = scripted('openrouter', ({ k, n }) => {
        if (k === 1 && n === 1) throw lengthFailure(100, 100, 95, 0.1);
        if (k === 1) return { tokensIn: 10, tokensOut: 5, costUsd: 0.01, reasoningTokens: 2 };
        return { tokensIn: 10, tokensOut: 1, costUsd: 0.1, reasoningTokens: null };
      });
      const events: ReviewEvent[] = [];
      const outcome = await reviewPullRequest({
        ...base,
        diff: makeDiff(7, 10),
        llm,
        mapConcurrency: 1,
        onEvent: (e) => events.push(e),
      });
      expect(calls.filter((c) => c.k === 1)).toHaveLength(2);
      expect(calls.filter((c) => c.k !== 1).every((c) => c.n === 1)).toBe(true);
      expect(outcome.tokensIn).toBe(30 + 110);
      expect(outcome.tokensOut).toBe(3 + 105);
      expect(outcome.costUsd).toBeCloseTo(0.3 + 0.11);
      expect(outcome.reasoningTokens).toBe(97);
      const retry = events.find((e) => e.msg.includes('retrying once'));
      expect(retry?.kind).toBe('info');
      expect(retry?.msg).toBe(
        'map [2/4]: output cap hit with 95 reasoning tokens; retrying once with reasoning off',
      );
    });

    it('does not retry a length failure below REASONING_RUNAWAY_RATIO; it keeps the truncation hint', async () => {
      const { llm, calls } = scripted('openrouter', () => {
        throw lengthFailure(100, 100, Math.floor(100 * REASONING_RUNAWAY_RATIO) - 1);
      });
      const e = (await reviewPullRequest({
        ...base,
        strategy: 'single-pass',
        diff: makeDiff(2, 10),
        llm,
      }).catch((x: unknown) => x)) as StructuredOutputError;
      expect(calls).toHaveLength(1);
      expect(e.message).toContain(REVIEW_TRUNCATION_HINT);
      expect(e.message).not.toContain('hidden reasoning');
    });

    it('does not retry a runaway-ratio failure that is not a length failure', async () => {
      const { llm, calls } = scripted('openrouter', () => {
        throw new StructuredOutputError('OpenRouter', {
          schemaName: 'Review',
          attempts: 3,
          issues: '- x',
          finishReason: 'stop',
          tokensIn: 1,
          tokensOut: 100,
          costUsd: 0.1,
          reasoningTokens: 100,
          raw: '',
        });
      });
      await reviewPullRequest({ ...base, strategy: 'single-pass', diff: makeDiff(2, 10), llm }).catch(
        () => undefined,
      );
      expect(calls).toHaveLength(1);
    });

    it('a runaway failure at exactly REASONING_RUNAWAY_RATIO is retried', async () => {
      const { llm, calls } = scripted('openrouter', ({ n }) => {
        if (n === 1) throw lengthFailure(1, 100, 100 * REASONING_RUNAWAY_RATIO);
        return {};
      });
      await reviewPullRequest({ ...base, strategy: 'single-pass', diff: makeDiff(2, 10), llm });
      expect(calls).toHaveLength(2);
    });
  });
});

describe('reviewPullRequest (project-context specs, AC-56)', () => {
  function twoFileDiff(): UnifiedDiff {
    const paths = ['a.ts', 'b.ts'];
    const raw = paths
      .map((p) =>
        [
          `diff --git a/${p} b/${p}`,
          `--- a/${p}`,
          `+++ b/${p}`,
          '@@ -0,0 +1,10 @@',
          ...Array.from({ length: 10 }, (_, i) => `+line ${i + 1}`),
        ].join('\n'),
      )
      .join('\n');
    return {
      raw,
      files: paths.map((path) => ({
        path,
        additions: 10,
        deletions: 0,
        hunks: [
          {
            file: path,
            oldStart: 0,
            oldLines: 0,
            newStart: 1,
            newLines: 10,
            newLineNumbers: Array.from({ length: 10 }, (_, i) => i + 1),
          },
        ],
      })),
    };
  }
  const empty = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };
  const userPrompts = (llm: MockLLMProvider) =>
    llm.calls
      .filter((c) => c.method === 'completeStructured')
      .map(
        (c) =>
          (c.req as StructuredRequest<unknown>).messages.find((m) => m.role === 'user')!.content,
      );

  it('every map-reduce chunk call carries the same path-labelled Project context section', async () => {
    const llm = new MockLLMProvider('openai', { structured: empty });
    const outcome = await reviewPullRequest({
      systemPrompt: 's',
      model: 'm',
      strategy: 'map-reduce',
      mapChunkMaxLines: 5,
      diff: twoFileDiff(),
      llm,
      specs: [{ path: 'docs/arch/layering.md', content: 'LAYERING-BODY' }],
    });
    expect(outcome.mode).toBe('map-reduce');
    const prompts = userPrompts(llm);
    expect(prompts).toHaveLength(2);
    for (const p of prompts) {
      expect(p).toContain('## Project context');
      expect(p).toContain('<untrusted source="docs/arch/layering.md">\nLAYERING-BODY\n</untrusted>');
    }
    expect(outcome.assembly.specs).toContain('<untrusted source="docs/arch/layering.md">');
  });

  it('single-pass: one call, section present; with no specs the section is absent', async () => {
    const llm = new MockLLMProvider('openai', { structured: empty });
    const base = { systemPrompt: 's', model: 'm', strategy: 'single-pass' as const, diff: twoFileDiff(), llm };
    await reviewPullRequest({ ...base, specs: [{ path: 'specs/a.md', content: 'X' }] });
    await reviewPullRequest(base);
    const prompts = userPrompts(llm);
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toContain('<untrusted source="specs/a.md">');
    expect(prompts[1]).not.toContain('## Project context');
  });
});
