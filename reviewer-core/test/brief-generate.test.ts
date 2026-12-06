/**
 * `generateBrief` (`brief/generate.ts`): exactly one structured call with
 * `maxRetries: 0`, the output cap, and error propagation (AC-4, Q1, IMP6).
 */
import { describe, it, expect } from 'vitest';
import type { ChatMessage } from '@devdigest/shared';
import { MockLLMProvider } from '../../server/src/adapters/mocks.js';
import { generateBrief, BriefModelOutput } from '../src/index.js';

const messages: ChatMessage[] = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: 'user' },
];

const fixture = {
  summary: 'Does X',
  risks: [],
  review_focus: [{ file: 'a.ts', line: 3, reason: 'look' }],
};

describe('generateBrief', () => {
  it('makes exactly one completeStructured call with maxRetries 0 and the output cap', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    const res = await generateBrief({ llm, model: 'm-1', messages, maxTokens: 2000, sessionId: 's-1' });

    const calls = llm.calls.filter((c) => c.method === 'completeStructured');
    expect(llm.calls).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req).toMatchObject({
      model: 'm-1',
      schemaName: 'BriefModelOutput',
      messages,
      maxRetries: 0,
      maxTokens: 2000,
      sessionId: 's-1',
    });
    expect(res.output).toEqual(fixture);
    expect(res).toMatchObject({ tokensIn: 100, tokensOut: 50, costUsd: 0.001, attempts: 1 });
  });

  it('omits sessionId when none is given', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    await generateBrief({ llm, model: 'm', messages, maxTokens: 2000 });
    expect(llm.calls[0]!.req).not.toHaveProperty('sessionId');
  });

  it('does not call again when the schema fails: the error propagates after one call', async () => {
    const llm = new MockLLMProvider('openai', { structured: { summary: 42 } });
    await expect(generateBrief({ llm, model: 'm', messages, maxTokens: 2000 })).rejects.toThrow(
      /failed schema/,
    );
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
  });

  it('propagates a provider error unchanged', async () => {
    const boom = new Error('provider down');
    const llm = new MockLLMProvider();
    llm.completeStructured = async () => {
      throw boom;
    };
    await expect(generateBrief({ llm, model: 'm', messages, maxTokens: 10 })).rejects.toBe(boom);
  });

  it('passes the BriefModelOutput schema', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    await generateBrief({ llm, model: 'm', messages, maxTokens: 10 });
    expect((llm.calls[0]!.req as { schema: unknown }).schema).toBe(BriefModelOutput);
  });
});
