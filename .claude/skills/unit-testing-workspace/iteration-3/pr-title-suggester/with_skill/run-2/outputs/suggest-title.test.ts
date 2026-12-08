import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLLMProvider } from '../../../src/adapters/mocks.js';
import { MAX_TITLE_LENGTH, suggestPrTitle } from './suggest-title.js';

const MODEL = 'gpt-4.1';
const FALLBACK = 'feature/add-login-page';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('suggestPrTitle', () => {
  it('returns the normalized LLM title and sends the diff summary to the model', async () => {
    const llm = new MockLLMProvider('openai', {
      completionText: '\n  "feat: add   login page."  \nextra explanation line',
    });

    const result = await suggestPrTitle(llm, MODEL, 'Adds a login page', FALLBACK);

    // The first non-empty line is cleaned of quotes, trailing period and extra spaces.
    expect(result).toEqual({ title: 'feat: add login page', source: 'llm' });
    // Exactly one deterministic completion is requested, carrying the model and the diff summary.
    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0]).toEqual({
      method: 'complete',
      req: {
        model: MODEL,
        temperature: 0,
        maxTokens: 60,
        messages: [
          { role: 'system', content: 'Write a concise conventional-commit style PR title.' },
          { role: 'user', content: 'Adds a login page' },
        ],
      },
    });
  });

  it('truncates an over-long LLM title to the maximum length with an ellipsis', async () => {
    const llm = new MockLLMProvider('openai', { completionText: 'a'.repeat(100) });

    const result = await suggestPrTitle(llm, MODEL, 'big diff', FALLBACK);

    // A title longer than the limit is cut to MAX_TITLE_LENGTH chars, ending in an ellipsis.
    expect(result).toEqual({ title: 'a'.repeat(MAX_TITLE_LENGTH - 1) + '…', source: 'llm' });
  });

  it('falls back to the branch name without calling the LLM when the diff summary is blank', async () => {
    const llm = new MockLLMProvider();

    const result = await suggestPrTitle(llm, MODEL, '   \n\t ', FALLBACK);

    // With nothing to summarise, the fallback is used and the model is never asked.
    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
    expect(llm.calls).toHaveLength(0);
  });

  it('falls back to the branch name when the LLM call rejects', async () => {
    const llm = new MockLLMProvider();
    vi.spyOn(llm, 'complete').mockRejectedValueOnce(new Error('rate limited'));

    const result = await suggestPrTitle(llm, MODEL, 'Adds a login page', FALLBACK);

    // An LLM failure is swallowed and the branch name is returned instead of throwing.
    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
  });

  it('falls back to the branch name when the LLM answers with only quotes and whitespace', async () => {
    const llm = new MockLLMProvider('openai', { completionText: '\n  ""  \n' });

    const result = await suggestPrTitle(llm, MODEL, 'Adds a login page', FALLBACK);

    // An answer that normalizes to an empty title is not usable, so the fallback wins.
    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
  });
});
