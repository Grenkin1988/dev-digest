import { describe, it, expect, vi, afterEach } from 'vitest';
import type { CompletionRequest, LLMProvider } from '@devdigest/shared';
import { MAX_TITLE_LENGTH, suggestPrTitle } from './suggest-title.js';

const MODEL = 'test-model';
const FALLBACK = 'feature/add-login';

function makeLlm(complete: (req: CompletionRequest) => Promise<{ text: string }>) {
  const fn = vi.fn(async (req: CompletionRequest) => {
    const { text } = await complete(req);
    return { text, model: req.model, tokensIn: 1, tokensOut: 1, costUsd: null };
  });
  const llm = {
    id: 'openai',
    listModels: vi.fn(),
    complete: fn,
    completeStructured: vi.fn(),
    embed: vi.fn(),
  } as unknown as LLMProvider;
  return { llm, complete: fn };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('suggestPrTitle', () => {
  it('returns the normalized LLM title with source "llm"', async () => {
    const { llm } = makeLlm(async () => ({ text: '"feat: add login page."\n' }));

    const result = await suggestPrTitle(llm, MODEL, 'adds login page', FALLBACK);

    expect(result).toEqual({ title: 'feat: add login page', source: 'llm' });
  });

  it('sends the model, deterministic settings and diff summary to the LLM', async () => {
    const { llm, complete } = makeLlm(async () => ({ text: 'feat: x' }));

    await suggestPrTitle(llm, MODEL, 'diff summary here', FALLBACK);

    expect(complete).toHaveBeenCalledTimes(1);
    const req = complete.mock.calls[0]![0];
    expect(req.model).toBe(MODEL);
    expect(req.temperature).toBe(0);
    expect(req.maxTokens).toBe(60);
    expect(req.messages[0]!.role).toBe('system');
    expect(req.messages[1]).toEqual({ role: 'user', content: 'diff summary here' });
  });

  it('uses the first non-empty line of a multi-line LLM response', async () => {
    const { llm } = makeLlm(async () => ({
      text: '\n   \nfix:   handle   null user\nSome explanation that follows.',
    }));

    const result = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

    expect(result).toEqual({ title: 'fix: handle null user', source: 'llm' });
  });

  it('truncates an overly long LLM title with an ellipsis', async () => {
    const long = 'feat: ' + 'a'.repeat(200);
    const { llm } = makeLlm(async () => ({ text: long }));

    const result = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

    expect(result.source).toBe('llm');
    expect(result.title.length).toBe(MAX_TITLE_LENGTH);
    expect(result.title.endsWith('…')).toBe(true);
    expect(result.title.startsWith('feat: aaa')).toBe(true);
  });

  it('keeps a title of exactly MAX_TITLE_LENGTH untouched', async () => {
    const exact = 'x'.repeat(MAX_TITLE_LENGTH);
    const { llm } = makeLlm(async () => ({ text: exact }));

    const result = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

    expect(result).toEqual({ title: exact, source: 'llm' });
  });

  it('falls back without calling the LLM when the diff summary is empty', async () => {
    const { llm, complete } = makeLlm(async () => ({ text: 'feat: never' }));

    const result = await suggestPrTitle(llm, MODEL, '', FALLBACK);

    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
    expect(complete).not.toHaveBeenCalled();
  });

  it('treats a whitespace-only diff summary as empty', async () => {
    const { llm, complete } = makeLlm(async () => ({ text: 'feat: never' }));

    const result = await suggestPrTitle(llm, MODEL, '  \n\t ', FALLBACK);

    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
    expect(complete).not.toHaveBeenCalled();
  });

  it('falls back when the LLM call rejects', async () => {
    const { llm } = makeLlm(async () => {
      throw new Error('rate limited');
    });

    const result = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
  });

  it.each([
    ['empty string', ''],
    ['only whitespace/newlines', '  \n \n  '],
    ['only quotes', '""'],
  ])('falls back when the LLM returns %s', async (_label, text) => {
    const { llm } = makeLlm(async () => ({ text }));

    const result = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);

    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
  });

  it('normalizes the fallback title too', async () => {
    const { llm } = makeLlm(async () => {
      throw new Error('boom');
    });
    const longFallback = `'${'b'.repeat(100)}.'`;

    const result = await suggestPrTitle(llm, MODEL, 'diff', longFallback);

    expect(result.source).toBe('fallback');
    expect(result.title).toBe('b'.repeat(MAX_TITLE_LENGTH - 1) + '…');
  });
});
