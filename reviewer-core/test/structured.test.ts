/**
 * Structured-output parsing (`llm/structured.ts`): strict JSON first, then
 * fence/brace extraction, and a reprompt message that names the bad fields.
 */
import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { extractJson, parseWithRepair, StructuredOutputError } from '../src/index.js';
import { sumReasoning } from '../src/llm/structured.js';

const Schema = z.object({ verdict: z.enum(['approve', 'comment']), score: z.number() });

describe('extractJson', () => {
  it('strips a ```json fence', () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it('takes the first balanced object out of prose', () => {
    expect(extractJson('Sure! {"a":{"b":2}} hope that helps')).toBe('{"a":{"b":2}}');
  });

  it('handles a top-level array', () => {
    expect(extractJson('result: [1,[2,3]] end')).toBe('[1,[2,3]]');
  });
});

describe('parseWithRepair', () => {
  it('parses strict JSON whose string values contain fences and braces', () => {
    const raw = JSON.stringify({ verdict: 'comment', score: 5, note: '```js\n{ x }\n```' });
    const res = parseWithRepair(Schema.passthrough(), raw);
    expect(res.ok).toBe(true);
  });

  it('falls back to extraction for prose-wrapped output', () => {
    const res = parseWithRepair(Schema, 'Answer: {"verdict":"approve","score":90}');
    expect(res).toEqual({ ok: true, data: { verdict: 'approve', score: 90 } });
  });

  it('asks for valid JSON when nothing parses', () => {
    const res = parseWithRepair(Schema, 'no json here');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.repromptMessage).toMatch(/valid JSON/);
  });

  it('names the failing fields when the shape is wrong', () => {
    const res = parseWithRepair(Schema, '{"verdict":"maybe","score":"high"}');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('verdict');
      expect(res.error).toContain('score');
    }
  });
});

describe('StructuredOutputError.with', () => {
  const base = (
    over: { costUsd?: number | null; finishReason?: string | null; reasoningTokens?: number | null } = {},
  ) =>
    new StructuredOutputError('OpenRouter', {
      schemaName: 'Review',
      attempts: 1,
      issues: '- verdict: Required',
      finishReason: 'length',
      tokensIn: 100,
      tokensOut: 10,
      costUsd: 0.5,
      raw: '{"verdict":',
      ...over,
    });

  it('adds tokens and cost to the spend', () => {
    const e = base().with({ tokensIn: 40, tokensOut: 5, costUsd: 0.25 });
    expect(e.tokensIn).toBe(140);
    expect(e.tokensOut).toBe(15);
    expect(e.costUsd).toBeCloseTo(0.75);
  });

  it('propagates a null cost ("no data") from either side', () => {
    expect(base().with({ costUsd: null }).costUsd).toBeNull();
    expect(base({ costUsd: null }).with({ costUsd: 0.25 }).costUsd).toBeNull();
  });

  it('leaves the spend untouched when the patch has no spend', () => {
    const e = base().with({});
    expect([e.tokensIn, e.tokensOut, e.costUsd]).toEqual([100, 10, 0.5]);
  });

  it('appends the hint to the message', () => {
    const e = base().with({ hint: 'Use map-reduce.' });
    expect(e.hint).toBe('Use map-reduce.');
    expect(e.message).toContain('cut off at the model\'s output token limit');
    expect(e.message).toContain('not retried');
    expect(e.message).toContain('Use map-reduce.');
    expect(e.message).toContain('Issues: verdict: Required');
  });

  it('keeps name, instanceof, finishReason, rawTail, provider, schema, attempts and issues', () => {
    const orig = base();
    const e = orig.with({ tokensIn: 1, hint: 'h' });
    expect(e).not.toBe(orig);
    expect(e).toBeInstanceOf(StructuredOutputError);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('StructuredOutputError');
    expect(e.finishReason).toBe('length');
    expect(e.rawTail).toBe('{"verdict":');
    expect(e.provider).toBe('OpenRouter');
    expect(e.schemaName).toBe('Review');
    expect(e.attempts).toBe(1);
    expect(e.issues).toBe('- verdict: Required');
  });

  it('keeps a hint set earlier when the patch has none, and does not mutate the original', () => {
    const hinted = base().with({ hint: 'first' });
    expect(hinted.with({ tokensIn: 1 }).hint).toBe('first');
    expect(base().hint).toBeUndefined();
  });

  it('non-length failures keep the schema-validation message', () => {
    const e = base({ finishReason: 'stop' }).with({ hint: 'h' });
    expect(e.message).toContain('failed schema validation for Review');
    expect(e.message).toContain('finish_reason=stop');
    expect(e.message).not.toContain('cut off');
  });

  it('reasoningTokens defaults to null', () => {
    expect(base().reasoningTokens).toBeNull();
  });

  it('with() sums non-null reasoning tokens (null+null = null, 5+null = 5, null+3 = 3, 5+3 = 8)', () => {
    expect(base().with({ reasoningTokens: null }).reasoningTokens).toBeNull();
    expect(base().with({}).reasoningTokens).toBeNull();
    expect(base({ reasoningTokens: 5 }).with({ reasoningTokens: null }).reasoningTokens).toBe(5);
    expect(base({ reasoningTokens: 5 }).with({}).reasoningTokens).toBe(5);
    expect(base().with({ reasoningTokens: 3 }).reasoningTokens).toBe(3);
    expect(base({ reasoningTokens: 5 }).with({ reasoningTokens: 3 }).reasoningTokens).toBe(8);
  });

  it('with() keeps the other fields when folding reasoning tokens', () => {
    const e = base({ reasoningTokens: 5 }).with({ reasoningTokens: 3 });
    expect([e.tokensIn, e.tokensOut, e.costUsd]).toEqual([100, 10, 0.5]);
    expect(e.finishReason).toBe('length');
    expect(e.rawTail).toBe('{"verdict":');
    expect(e.attempts).toBe(1);
  });
});

describe('sumReasoning', () => {
  it('is null only when both parts are null/undefined', () => {
    expect(sumReasoning(null, null)).toBeNull();
    expect(sumReasoning(undefined, null)).toBeNull();
    expect(sumReasoning(5, null)).toBe(5);
    expect(sumReasoning(null, 0)).toBe(0);
    expect(sumReasoning(2, 3)).toBe(5);
  });
});
