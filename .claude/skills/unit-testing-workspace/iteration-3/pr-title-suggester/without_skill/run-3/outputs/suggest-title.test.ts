import { describe, it, expect, vi, afterEach } from 'vitest';
import type { CompletionRequest, CompletionResult, LLMProvider } from '@devdigest/shared';
import { suggestPrTitle, MAX_TITLE_LENGTH } from './suggest-title.js';

function makeLlm(
  complete: (req: CompletionRequest) => Promise<CompletionResult>,
): { llm: LLMProvider; complete: ReturnType<typeof vi.fn> } {
  const completeFn = vi.fn(complete);
  const llm: LLMProvider = {
    id: 'openai',
    listModels: vi.fn(async () => []),
    complete: completeFn,
    completeStructured: vi.fn(async () => {
      throw new Error('not used');
    }),
    embed: vi.fn(async () => []),
  };
  return { llm, complete: completeFn };
}

function result(text: string): CompletionResult {
  return { text, model: 'm', tokensIn: 1, tokensOut: 1, costUsd: null };
}

const MODEL = 'test-model';
const FALLBACK = 'feature/add-login';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('suggestPrTitle', () => {
  it('returns the LLM title with source "llm" on success', async () => {
    const { llm } = makeLlm(async () => result('feat: add login page'));
    const out = await suggestPrTitle(llm, MODEL, 'Added a login page', FALLBACK);
    expect(out).toEqual({ title: 'feat: add login page', source: 'llm' });
  });

  it('sends the model, deterministic settings and diff summary to the LLM', async () => {
    const { llm, complete } = makeLlm(async () => result('feat: x'));
    await suggestPrTitle(llm, MODEL, 'diff summary here', FALLBACK);
    expect(complete).toHaveBeenCalledTimes(1);
    const req = complete.mock.calls[0]![0] as CompletionRequest;
    expect(req.model).toBe(MODEL);
    expect(req.temperature).toBe(0);
    expect(req.maxTokens).toBe(60);
    expect(req.messages).toHaveLength(2);
    expect(req.messages[0]!.role).toBe('system');
    expect(req.messages[1]).toEqual({ role: 'user', content: 'diff summary here' });
  });

  it('normalizes the LLM output: first non-empty line, quotes, trailing period, whitespace', async () => {
    const { llm } = makeLlm(async () =>
      result('\n\n  "fix:   handle   null user."  \nExplanation follows'),
    );
    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);
    expect(out).toEqual({ title: 'fix: handle null user', source: 'llm' });
  });

  it('truncates an overlong LLM title to MAX_TITLE_LENGTH with an ellipsis', async () => {
    const long = 'feat: ' + 'a'.repeat(200);
    const { llm } = makeLlm(async () => result(long));
    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);
    expect(out.source).toBe('llm');
    expect(out.title.length).toBe(MAX_TITLE_LENGTH);
    expect(out.title.endsWith('…')).toBe(true);
    expect(out.title.startsWith('feat: aaa')).toBe(true);
  });

  it('keeps a title of exactly MAX_TITLE_LENGTH untouched', async () => {
    const exact = 'x'.repeat(MAX_TITLE_LENGTH);
    const { llm } = makeLlm(async () => result(exact));
    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);
    expect(out).toEqual({ title: exact, source: 'llm' });
  });

  it('falls back without calling the LLM when the diff summary is empty', async () => {
    const { llm, complete } = makeLlm(async () => result('feat: never'));
    const out = await suggestPrTitle(llm, MODEL, '', FALLBACK);
    expect(out).toEqual({ title: FALLBACK, source: 'fallback' });
    expect(complete).not.toHaveBeenCalled();
  });

  it('falls back without calling the LLM when the diff summary is whitespace only', async () => {
    const { llm, complete } = makeLlm(async () => result('feat: never'));
    const out = await suggestPrTitle(llm, MODEL, '  \n\t ', FALLBACK);
    expect(out).toEqual({ title: FALLBACK, source: 'fallback' });
    expect(complete).not.toHaveBeenCalled();
  });

  it('falls back when the LLM call rejects', async () => {
    const { llm } = makeLlm(async () => {
      throw new Error('rate limited');
    });
    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);
    expect(out).toEqual({ title: FALLBACK, source: 'fallback' });
  });

  it('falls back when the LLM returns an empty / blank response', async () => {
    const { llm } = makeLlm(async () => result('   \n  \n'));
    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);
    expect(out).toEqual({ title: FALLBACK, source: 'fallback' });
  });

  it('falls back when the LLM returns only quotes that normalize to empty', async () => {
    const { llm } = makeLlm(async () => result('""'));
    const out = await suggestPrTitle(llm, MODEL, 'diff', FALLBACK);
    expect(out).toEqual({ title: FALLBACK, source: 'fallback' });
  });

  it('normalizes the fallback title too', async () => {
    const { llm } = makeLlm(async () => {
      throw new Error('boom');
    });
    const out = await suggestPrTitle(llm, MODEL, 'diff', '  "wip:   branch  name."  ');
    expect(out).toEqual({ title: 'wip: branch name', source: 'fallback' });
  });

  it('truncates an overlong fallback', async () => {
    const { llm } = makeLlm(async () => result(''));
    const out = await suggestPrTitle(llm, MODEL, 'diff', 'b'.repeat(100));
    expect(out.source).toBe('fallback');
    expect(out.title).toBe('b'.repeat(MAX_TITLE_LENGTH - 1) + '…');
  });
});
