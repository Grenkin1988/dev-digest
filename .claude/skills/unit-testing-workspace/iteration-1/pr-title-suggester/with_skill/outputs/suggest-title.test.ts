import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLLMProvider } from '../../../src/adapters/mocks.js';
import { MAX_TITLE_LENGTH, suggestPrTitle } from './suggest-title.js';

const MODEL = 'gpt-4.1';
const DIFF = 'Adds retry with backoff to the GitHub client';
const FALLBACK = 'feature/github-retry';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('suggestPrTitle', () => {
  it('returns the normalized LLM title and sends the diff summary to the model', async () => {
    const llm = new MockLLMProvider('openai', {
      completionText: '\n  "feat(github): add retry   with backoff."\nextra explanation line',
    });

    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);

    // The first non-empty line is used, with quotes, trailing period and repeated spaces stripped.
    expect(result).toEqual({ title: 'feat(github): add retry with backoff', source: 'llm' });
    // Exactly one deterministic completion is requested, carrying the diff summary as the user turn.
    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0]).toEqual({
      method: 'complete',
      req: {
        model: MODEL,
        temperature: 0,
        maxTokens: 60,
        messages: [
          { role: 'system', content: 'Write a concise conventional-commit style PR title.' },
          { role: 'user', content: DIFF },
        ],
      },
    });
  });

  it('truncates an over-long LLM title with an ellipsis', async () => {
    const llm = new MockLLMProvider('openai', { completionText: 'feat: ' + 'x'.repeat(200) });

    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);

    // A title longer than the limit is cut to exactly MAX_TITLE_LENGTH chars, ending in an ellipsis.
    expect(result.source).toBe('llm');
    expect(result.title).toHaveLength(MAX_TITLE_LENGTH);
    expect(result.title.endsWith('…')).toBe(true);
  });

  it('falls back to the branch name without calling the LLM when the diff summary is blank', async () => {
    const llm = new MockLLMProvider('openai', { completionText: 'feat: should not be used' });

    const result = await suggestPrTitle(llm, MODEL, '   \n\t ', FALLBACK);

    // With nothing to summarize the branch name is used and no model call is spent.
    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
    expect(llm.calls).toHaveLength(0);
  });

  it('falls back to the branch name when the LLM returns only whitespace or quotes', async () => {
    const llm = new MockLLMProvider('openai', { completionText: '\n  ""  \n' });

    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);

    // An answer that normalizes to an empty title is unusable, so the branch name wins.
    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
  });
});
