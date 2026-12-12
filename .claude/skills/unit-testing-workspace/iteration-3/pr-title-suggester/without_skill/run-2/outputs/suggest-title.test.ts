import { describe, it, expect, vi, afterEach } from 'vitest';
import type { LLMProvider, CompletionResult } from '@devdigest/shared';
import { suggestPrTitle, MAX_TITLE_LENGTH } from './suggest-title.js';

const MODEL = 'test-model';
const FALLBACK = 'feature/add-login';

function makeLlm(
  complete: LLMProvider['complete'],
): { llm: LLMProvider; complete: ReturnType<typeof vi.fn> } {
  const completeMock = vi.fn(complete);
  const llm: LLMProvider = {
    id: 'openai',
    listModels: vi.fn(async () => []),
    complete: completeMock,
    completeStructured: vi.fn(async () => {
      throw new Error('not used');
    }),
    embed: vi.fn(async () => []),
  };
  return { llm, complete: completeMock };
}

function result(text: string): CompletionResult {
  return { text, model: MODEL, tokensIn: 10, tokensOut: 5, costUsd: null };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('suggestPrTitle', () => {
  it('returns the LLM title with source "llm" on success', async () => {
    const { llm } = makeLlm(async () => result('feat: add login form'));

    const out = await suggestPrTitle(llm, MODEL, 'adds a login form', FALLBACK);

    expect(out).toEqual({ title: 'feat: add login form', source: 'llm' });
  });

  it('sends model, deterministic params, and the diff summary as the user message', async () => {
    const { llm, complete } = makeLlm(async () => result('feat: x'));

    await suggestPrTitle(llm, MODEL, 'diff summary here', FALLBACK);

    expect(complete).toHaveBeenCalledTimes(1);
    const req = complete.mock.calls[0]![0];
    expect(req.model).toBe(MODEL);
    expect(req.temperature).toBe(0);
    expect(req.maxTokens).toBe(60);
    expect(req.messages[0].role).toBe('system');
    expect(req.messages[1]).toEqual({ role: 'user', content: 'diff summary here' });
  });

  it('normalizes LLM output: first non-empty line, quotes, trailing period, whitespace', async () => {
    const { llm } = makeLlm(async () =>
      result('\n\n  "fix:   handle   null user."  \nsecond line ignored'),
    );

    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

    expect(out).toEqual({ title: 'fix: handle null user', source: 'llm' });
  });

  it('truncates overly long LLM titles to MAX_TITLE_LENGTH with an ellipsis', async () => {
    const long = 'feat: ' + 'a'.repeat(200);
    const { llm } = makeLlm(async () => result(long));

    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

    expect(out.source).toBe('llm');
    expect(out.title).toHaveLength(MAX_TITLE_LENGTH);
    expect(out.title.endsWith('…')).toBe(true);
    expect(out.title.startsWith('feat: aaa')).toBe(true);
  });

  it('keeps a title of exactly MAX_TITLE_LENGTH characters untouched', async () => {
    const exact = 'x'.repeat(MAX_TITLE_LENGTH);
    const { llm } = makeLlm(async () => result(exact));

    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

    expect(out).toEqual({ title: exact, source: 'llm' });
  });

  it.each(['', '   ', '\n\t\n'])(
    'falls back without calling the LLM when diff summary is blank (%j)',
    async (diff) => {
      const { llm, complete } = makeLlm(async () => result('feat: should not be used'));

      const out = await suggestPrTitle(llm, MODEL, diff, FALLBACK);

      expect(out).toEqual({ title: FALLBACK, source: 'fallback' });
      expect(complete).not.toHaveBeenCalled();
    },
  );

  it('falls back when the LLM call rejects', async () => {
    const { llm, complete } = makeLlm(async () => {
      throw new Error('rate limited');
    });

    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

    expect(complete).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ title: FALLBACK, source: 'fallback' });
  });

  it.each(['', '   ', '\n\n', '""', "''", '```'])(
    'falls back when the LLM output normalizes to empty (%j)',
    async (text) => {
      const { llm } = makeLlm(async () => result(text));

      const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

      expect(out).toEqual({ title: FALLBACK, source: 'fallback' });
    },
  );

  it('normalizes the fallback title too', async () => {
    const longFallback = '  "' + 'b'.repeat(100) + '."  ';
    const { llm } = makeLlm(async () => {
      throw new Error('boom');
    });

    const out = await suggestPrTitle(llm, MODEL, 'diff', longFallback);

    expect(out.source).toBe('fallback');
    expect(out.title).toHaveLength(MAX_TITLE_LENGTH);
    expect(out.title).toBe('b'.repeat(MAX_TITLE_LENGTH - 1) + '…');
  });
});
