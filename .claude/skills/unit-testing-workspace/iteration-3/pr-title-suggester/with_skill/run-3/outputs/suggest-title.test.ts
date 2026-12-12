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
  it('returns the cleaned LLM title and sends the diff summary to the model', async () => {
    const llm = new MockLLMProvider('openai', {
      completionText: '\n  "feat(github): add retry with backoff."  \nExtra explanation line',
    });

    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);

    // The first non-empty line is used, with quotes, trailing period and padding stripped.
    expect(result).toEqual({ title: 'feat(github): add retry with backoff', source: 'llm' });
    // Exactly one completion is requested, deterministically, with the diff as the user message.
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

  it('truncates an over-long LLM title to the max length with an ellipsis', async () => {
    const llm = new MockLLMProvider('openai', { completionText: 'a'.repeat(100) });

    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);

    // The title is capped at MAX_TITLE_LENGTH characters, ending in a single ellipsis.
    expect(result.title).toBe('a'.repeat(MAX_TITLE_LENGTH - 1) + '…');
    expect(result.title).toHaveLength(MAX_TITLE_LENGTH);
    expect(result.source).toBe('llm');
  });

  it('falls back to the branch name without calling the LLM when the diff summary is blank', async () => {
    const llm = new MockLLMProvider('openai', { completionText: 'feat: unused' });

    const result = await suggestPrTitle(llm, MODEL, '   \n  ', FALLBACK);

    // With nothing to summarise, the fallback is used and no model call is spent.
    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
    expect(llm.calls).toHaveLength(0);
  });

  it('falls back to the branch name when the LLM call rejects', async () => {
    const llm = new MockLLMProvider();
    vi.spyOn(llm, 'complete').mockRejectedValueOnce(new Error('rate limited'));

    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);

    // A provider error is swallowed and the branch name is returned as the title.
    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
  });

  it('falls back to the branch name when the LLM answers with only quotes and whitespace', async () => {
    const llm = new MockLLMProvider('openai', { completionText: '\n  ""  \n' });

    const result = await suggestPrTitle(llm, MODEL, DIFF, FALLBACK);

    // An answer that normalises to an empty title is not usable, so the fallback wins.
    expect(result).toEqual({ title: FALLBACK, source: 'fallback' });
  });
});
