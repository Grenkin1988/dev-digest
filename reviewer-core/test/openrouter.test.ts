import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { OpenRouterProvider, OPENROUTER_STRUCTURED_REASONING } from '../src/llm/openrouter.js';
import { StructuredOutputError } from '../src/llm/structured.js';

const Schema = z.object({ category: z.enum(['bug', 'perf']) });

function reply(content: string, finish_reason = 'stop') {
  return {
    choices: [{ message: { content }, finish_reason }],
    usage: { prompt_tokens: 100, completion_tokens: 10 },
  };
}

/** Provider whose OpenAI client returns the given replies in order (no network). */
function providerWith(replies: unknown[], id: 'openrouter' | 'openai' = 'openrouter') {
  const create = vi.fn();
  for (const r of replies) create.mockResolvedValueOnce(r);
  const p = new OpenRouterProvider('key', { id });
  (p as unknown as { client: unknown }).client = { chat: { completions: { create } } };
  return { p, create };
}

const req = {
  model: 'm',
  schema: Schema,
  schemaName: 'Thing',
  messages: [{ role: 'user' as const, content: 'go' }],
  maxRetries: 2,
};

describe('OpenRouterProvider.completeStructured', () => {
  it('on a truncated reply (finish_reason=length) fails fast after ONE call with the issues, finish_reason and spend', async () => {
    const bad = reply('{"category":"contract"}', 'length');
    const { p, create } = providerWith([bad, bad, bad]);
    const err = await p.completeStructured(req).catch((e: unknown) => e);
    expect(create).toHaveBeenCalledTimes(1);
    expect(err).toBeInstanceOf(StructuredOutputError);
    const e = err as StructuredOutputError;
    expect(e.message).toContain('for Thing was cut off');
    expect(e.message).toContain('after 1 attempt(s)');
    expect(e.message).toContain('finish_reason=length');
    expect(e.message).toContain('category');
    expect(e.tokensIn).toBe(100);
    expect(e.tokensOut).toBe(10);
    expect(e.rawTail).toBe('{"category":"contract"}');
  });

  it('reports invalid JSON (e.g. truncated output) the same way', async () => {
    const cut = reply('{"category":"bu', 'length');
    const { p } = providerWith([cut, cut, cut]);
    await expect(p.completeStructured(req)).rejects.toThrow(/not valid JSON/);
  });

  it('a non-truncated invalid reply (finish_reason=stop) still retries maxRetries+1 times', async () => {
    const bad = reply('{"category":"contract"}', 'stop');
    const { p, create } = providerWith([bad, bad, bad, bad]);
    const err = await p.completeStructured(req).catch((e: unknown) => e);
    expect(create).toHaveBeenCalledTimes(3);
    expect(err).toBeInstanceOf(StructuredOutputError);
    const e = err as StructuredOutputError;
    expect(e.message).toContain('after 3 attempt(s)');
    expect(e.message).toContain('finish_reason=stop');
    expect(e.message).not.toContain('not retried');
    expect(e.tokensIn).toBe(300);
    expect(e.tokensOut).toBe(30);
  });

  it('a stop + invalid JSON reply retries, then a truncated retry stops at 2 calls', async () => {
    const { p, create } = providerWith([
      reply('{"category":"contract"}', 'stop'),
      reply('{"category":"bu', 'length'),
      reply('{"category":"bug"}', 'stop'), // must never be requested
    ]);
    const err = await p.completeStructured(req).catch((e: unknown) => e);
    expect(create).toHaveBeenCalledTimes(2);
    const e = err as StructuredOutputError;
    expect(e).toBeInstanceOf(StructuredOutputError);
    expect(e.attempts).toBe(2);
    expect(e.finishReason).toBe('length');
    expect(e.message).toContain('output token limit');
    expect(e.message).toContain('not retried');
    expect(e.message).toContain('after 2 attempt(s)');
    expect(e.tokensIn).toBe(200);
    expect(e.tokensOut).toBe(20);
  });

  it('keeps the real cost (usage.cost) on a truncated failure', async () => {
    const cut = {
      choices: [{ message: { content: '{"category":"bu' }, finish_reason: 'length' }],
      usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0.042 },
    };
    const { p } = providerWith([cut]);
    const e = (await p.completeStructured(req).catch((x: unknown) => x)) as StructuredOutputError;
    expect(e).toBeInstanceOf(StructuredOutputError);
    expect(e.costUsd).toBeCloseTo(0.042);
  });

  it('asks OpenRouter to route only to providers supporting every parameter', async () => {
    const { p, create } = providerWith([reply('{"category":"bug"}')]);
    const res = await p.completeStructured(req);
    expect(res.data).toEqual({ category: 'bug' });
    expect(create.mock.calls[0]![0]).toMatchObject({ provider: { require_parameters: true } });
  });

  it('does not send OpenRouter routing fields to plain OpenAI', async () => {
    const { p, create } = providerWith([reply('{"category":"bug"}')], 'openai');
    await p.completeStructured(req);
    expect(create.mock.calls[0]![0]).not.toHaveProperty('provider');
  });
});

function replyWithReasoning(content: string, reasoning: number | undefined, finish_reason = 'stop') {
  return {
    choices: [{ message: { content }, finish_reason }],
    usage: {
      prompt_tokens: 100,
      completion_tokens: 10,
      ...(reasoning === undefined ? {} : { completion_tokens_details: { reasoning_tokens: reasoning } }),
    },
  };
}

/** Like providerWith, but takes constructor options and queued errors/replies. */
function providerOpts(
  queue: unknown[],
  opts: ConstructorParameters<typeof OpenRouterProvider>[1] = {},
) {
  const create = vi.fn();
  for (const r of queue) {
    if (r instanceof Error) create.mockRejectedValueOnce(r);
    else create.mockResolvedValueOnce(r);
  }
  const p = new OpenRouterProvider('key', opts);
  (p as unknown as { client: unknown }).client = { chat: { completions: { create } } };
  return { p, create };
}

const statusError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

describe('OpenRouterProvider reasoning + output cap', () => {
  it('openrouter sends the default reasoning, max_tokens, require_parameters and usage.include', async () => {
    const { p, create } = providerWith([reply('{"category":"bug"}')]);
    await p.completeStructured({ ...req, maxTokens: 1234 });
    const body = create.mock.calls[0]![0];
    expect(body.reasoning).toEqual({ effort: 'medium', exclude: true });
    expect(body.reasoning).toEqual(OPENROUTER_STRUCTURED_REASONING);
    expect(body.max_tokens).toBe(1234);
    expect(body.provider).toEqual({ require_parameters: true });
    expect(body.usage).toEqual({ include: true });
  });

  it('omits max_tokens when req.maxTokens is unset', async () => {
    const { p, create } = providerWith([reply('{"category":"bug"}')]);
    await p.completeStructured(req);
    expect(create.mock.calls[0]![0]).not.toHaveProperty('max_tokens');
  });

  it('plain openai sends no reasoning', async () => {
    const { p, create } = providerWith([reply('{"category":"bug"}')], 'openai');
    await p.completeStructured(req);
    expect(create.mock.calls[0]![0]).not.toHaveProperty('reasoning');
  });

  it('req.reasoning overrides the default', async () => {
    const { p, create } = providerWith([reply('{"category":"bug"}')]);
    await p.completeStructured({ ...req, reasoning: { effort: 'none', exclude: true } });
    expect(create.mock.calls[0]![0].reasoning).toEqual({ effort: 'none', exclude: true });
  });

  it('constructor reasoning: null sends none', async () => {
    const { p, create } = providerOpts([reply('{"category":"bug"}')], { reasoning: null });
    await p.completeStructured(req);
    expect(create.mock.calls[0]![0]).not.toHaveProperty('reasoning');
  });

  it('never sends effort together with reasoning.max_tokens', async () => {
    const { p, create } = providerOpts([reply('{"category":"bug"}'), reply('{"category":"bug"}')], {
      reasoning: { max_tokens: 500, exclude: true },
    });
    await p.completeStructured(req);
    await p.completeStructured({ ...req, reasoning: { effort: 'high' } });
    for (const call of create.mock.calls) {
      const r = call[0].reasoning as Record<string, unknown>;
      expect('effort' in r && 'max_tokens' in r).toBe(false);
    }
    expect(create.mock.calls[0]![0].reasoning).toEqual({ max_tokens: 500, exclude: true });
  });

  it('sums reasoning_tokens across repair attempts', async () => {
    const { p } = providerWith([
      replyWithReasoning('{"category":"contract"}', 7),
      replyWithReasoning('{"category":"bug"}', 5),
    ]);
    const res = await p.completeStructured(req);
    expect(res.attempts).toBe(2);
    expect(res.reasoningTokens).toBe(12);
  });

  it('reasoningTokens is null when the provider reports none', async () => {
    const { p } = providerWith([replyWithReasoning('{"category":"bug"}', undefined)]);
    const res = await p.completeStructured(req);
    expect(res.reasoningTokens).toBeNull();
  });

  it('a length failure carries the reasoning tokens', async () => {
    const { p } = providerWith([replyWithReasoning('{"category":"bu', 9, 'length')]);
    const e = (await p.completeStructured(req).catch((x: unknown) => x)) as StructuredOutputError;
    expect(e).toBeInstanceOf(StructuredOutputError);
    expect(e.reasoningTokens).toBe(9);
  });

  it.each([404, 503])(
    'a %i with reasoning re-sends once without it, and the next call skips it',
    async (status) => {
      const { p, create } = providerOpts([
        statusError(status),
        reply('{"category":"bug"}'),
        reply('{"category":"bug"}'),
      ]);
      const res = await p.completeStructured(req);
      expect(res.data).toEqual({ category: 'bug' });
      expect(create).toHaveBeenCalledTimes(2);
      expect(create.mock.calls[0]![0]).toHaveProperty('reasoning');
      expect(create.mock.calls[1]![0]).not.toHaveProperty('reasoning');
      expect(create.mock.calls[1]![0]).toMatchObject({ provider: { require_parameters: true } });

      await p.completeStructured(req);
      expect(create).toHaveBeenCalledTimes(3);
      expect(create.mock.calls[2]![0]).not.toHaveProperty('reasoning');
    },
  );

  it('does not retry other errors', async () => {
    const { p, create } = providerOpts([statusError(500), reply('{"category":"bug"}')]);
    await expect(p.completeStructured(req)).rejects.toThrow('HTTP 500');
    expect(create).toHaveBeenCalledTimes(1);
  });
});
