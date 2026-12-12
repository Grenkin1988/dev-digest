import { describe, it, expect, vi, afterEach } from 'vitest';
import type { CompletionRequest, LLMProvider } from '@devdigest/shared';
import { suggestPrTitle, MAX_TITLE_LENGTH } from './suggest-title.js';

type CompleteImpl = (req: CompletionRequest) => Promise<{ text: string }>;

function makeLlm(impl: CompleteImpl) {
  const complete = vi.fn(async (req: CompletionRequest) => {
    const { text } = await impl(req);
    return { text, model: req.model, tokensIn: 1, tokensOut: 1, costUsd: null };
  });
  const llm: LLMProvider = {
    id: 'openai',
    listModels: vi.fn(async () => []),
    complete,
    completeStructured: vi.fn(async () => {
      throw new Error('not used');
    }),
    embed: vi.fn(async () => []),
  };
  return { llm, complete };
}

const MODEL = 'test-model';
const DIFF = 'Adds retry logic to the GitHub client';
const FALLBACK = 'feature/retry-github-client';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('suggestPrTitle', () => {
  it('returns the LLM title with source "llm" on success', async () => {
    const { llm } = makeLlm(async () => ({ text: 'feat: add retry to GitHub client' }));
    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);
    expect(result).toEqual({ title: 'feat: add retry to GitHub client', source: 'llm' });
  });

  it('sends the expected completion request to the LLM', async () => {
    const { llm, complete } = makeLlm(async () => ({ text: 'feat: x' }));
    await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);
    expect(complete).toHaveBeenCalledTimes(1);
    const req = complete.mock.calls[0]![0];
    expect(req.model).toBe(MODEL);
    expect(req.temperature).toBe(0);
    expect(req.maxTokens).toBe(60);
    expect(req.messages).toHaveLength(2);
    expect(req.messages[0]!.role).toBe('system');
    expect(req.messages[1]).toEqual({ role: 'user', content: DIFF });
  });

  it('normalizes the LLM output (first non-empty line, quotes, trailing dot, whitespace)', async () => {
    const { llm } = makeLlm(async () => ({
      text: '\n\n  "fix:   handle   null   user."  \nSome explanation that follows',
    }));
    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);
    expect(result).toEqual({ title: 'fix: handle null user', source: 'llm' });
  });

  it('truncates overly long LLM titles to MAX_TITLE_LENGTH with an ellipsis', async () => {
    const { llm } = makeLlm(async () => ({ text: 'feat: ' + 'a'.repeat(200) }));
    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);
    expect(result.source).toBe('llm');
    expect(result.title).toHaveLength(MAX_TITLE_LENGTH);
    expect(result.title.endsWith('…')).toBe(true);
  });

  it('keeps a title of exactly MAX_TITLE_LENGTH untouched', async () => {
    const exact = 'x'.repeat(MAX_TITLE_LENGTH);
    const { llm } = makeLlm(async () => ({ text: exact }));
    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);
    expect(result).toEqual({ title: exact, source: 'llm' });
  });

  it.each(['', '   ', '\n \t\n'])(
    'skips the LLM and uses the fallback when the diff summary is blank (%j)',
    async (diff) => {
      const { llm, complete } = makeLlm(async () => ({ text: 'feat: should not be used' }));
      const result = await suggestPrTitle(llm, MODEL, diff, FALLBACK);
      expect(complete).not.toHaveBeenCalled();
      expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
    },
  );

  it('falls back when the LLM throws', async () => {
    const { llm } = makeLlm(async () => {
      throw new Error('rate limited');
    });
    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);
    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
  });

  it.each(['', '   \n\n  ', '""', '.'])(
    'falls back when the LLM returns text that normalizes to empty (%j)',
    async (text) => {
      const { llm } = makeLlm(async () => ({ text }));
      const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);
      expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
    },
  );

  it('normalizes the fallback title too', async () => {
    const longFallback = '  "' + 'branch-name-'.repeat(10) + '"  ';
    const { llm } = makeLlm(async () => {
      throw new Error('boom');
    });
    const result = await suggestPrTitle(llm, MODEL, DIFF, longFallback);
    expect(result.source).toBe('fallback');
    expect(result.title).toHaveLength(MAX_TITLE_LENGTH);
    expect(result.title.startsWith('branch-name-')).toBe(true);
    expect(result.title.endsWith('…')).toBe(true);
  });

  it('returns an empty fallback title when the fallback itself is blank', async () => {
    const { llm } = makeLlm(async () => {
      throw new Error('boom');
    });
    const result = await suggestPrTitle(llm, MODEL, DIFF, '   ');
    expect(result).toEqual({ title: '', source: 'fallback' });
  });
});
