import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { OpenRouterProvider } from '../src/llm/openrouter.js';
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
  it('after the last failed attempt throws StructuredOutputError with the issues, finish_reason and spend', async () => {
    const bad = reply('{"category":"contract"}', 'length');
    const { p, create } = providerWith([bad, bad, bad]);
    const err = await p.completeStructured(req).catch((e: unknown) => e);
    expect(create).toHaveBeenCalledTimes(3);
    expect(err).toBeInstanceOf(StructuredOutputError);
    const e = err as StructuredOutputError;
    expect(e.message).toContain('for Thing after 3 attempt(s)');
    expect(e.message).toContain('finish_reason=length');
    expect(e.message).toContain('category');
    expect(e.tokensIn).toBe(300);
    expect(e.tokensOut).toBe(30);
    expect(e.rawTail).toBe('{"category":"contract"}');
  });

  it('reports invalid JSON (e.g. truncated output) the same way', async () => {
    const cut = reply('{"category":"bu', 'length');
    const { p } = providerWith([cut, cut, cut]);
    await expect(p.completeStructured(req)).rejects.toThrow(/not valid JSON/);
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
