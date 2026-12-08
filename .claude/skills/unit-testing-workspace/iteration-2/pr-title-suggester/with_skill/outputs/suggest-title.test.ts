import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompletionRequest } from '@devdigest/shared';
import { MockLLMProvider } from '../../../src/adapters/mocks.js';
import { MAX_TITLE_LENGTH, suggestPrTitle } from './suggest-title.js';

const MODEL = 'gpt-4.1';
const DIFF = 'Adds retry with backoff to the GitHub client';
const BRANCH = 'feat/github-retry';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('suggestPrTitle', () => {
  it('returns the normalized LLM title and sends the diff to the model', async () => {
    const llm = new MockLLMProvider('openai', {
      completionText: '\n  "feat(github): add retry with backoff."  \nsecond line ignored',
    });

    const result = await suggestPrTitle(llm, MODEL, DIFF, BRANCH);

    // The first non-empty line is used, with quotes, trailing period and padding removed.
    expect(result).toEqual({ title: 'feat(github): add retry with backoff', source: 'llm' });

    // Exactly one completion is requested, deterministically, with the diff as the user message.
    expect(llm.calls).toHaveLength(1);
    const req = llm.calls[0]!.req as CompletionRequest;
    expect(req.model).toBe(MODEL);
    expect(req.temperature).toBe(0);
    expect(req.messages.at(-1)).toEqual({ role: 'user', content: DIFF });
  });

  it('truncates an over-long LLM title to the max length with an ellipsis', async () => {
    const llm = new MockLLMProvider('openai', { completionText: 'a'.repeat(100) });

    const result = await suggestPrTitle(llm, MODEL, DIFF, BRANCH);

    // A long title is cut to exactly MAX_TITLE_LENGTH chars, ending in an ellipsis, and still counts as the LLM's.
    expect(result.source).toBe('llm');
    expect(result.title).toHaveLength(MAX_TITLE_LENGTH);
    expect(result.title).toBe('a'.repeat(MAX_TITLE_LENGTH - 1) + '…');
  });

  it('falls back to the branch name without calling the LLM when the diff summary is blank', async () => {
    const llm = new MockLLMProvider();

    const result = await suggestPrTitle(llm, MODEL, '   \n ', BRANCH);

    // With nothing to summarize, the branch name is used and no model call is spent.
    expect(result).toEqual({ title: BRANCH, source: 'fallback' });
    expect(llm.calls).toHaveLength(0);
  });

  it('falls back to the branch name when the LLM call rejects', async () => {
    const llm = new MockLLMProvider();
    vi.spyOn(llm, 'complete').mockRejectedValueOnce(new Error('rate limited'));

    const result = await suggestPrTitle(llm, MODEL, DIFF, BRANCH);

    // A provider error is swallowed and the branch name is returned instead of throwing.
    expect(result).toEqual({ title: BRANCH, source: 'fallback' });
  });

  it('falls back to the branch name when the LLM answers with nothing usable', async () => {
    const llm = new MockLLMProvider('openai', { completionText: '  \n\n  ' });

    const result = await suggestPrTitle(llm, MODEL, DIFF, BRANCH);

    // A blank answer yields an empty title, so the branch name is used instead.
    expect(result).toEqual({ title: BRANCH, source: 'fallback' });
  });

  it('normalizes the fallback title too', async () => {
    const llm = new MockLLMProvider();

    const result = await suggestPrTitle(llm, MODEL, '', '  "fix/flaky   test."  ');

    // The fallback goes through the same cleanup: quotes, trailing period and extra whitespace removed.
    expect(result).toEqual({ title: 'fix/flaky test', source: 'fallback' });
  });
});
