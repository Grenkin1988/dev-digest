import { describe, it, expect } from 'vitest';
import { parseRunTargets, taskLine } from '../src/modules/reviews/helpers.js';

/**
 * Unit coverage for the review task-line. The key invariant: our trusted
 * instruction always tells the model to review the whole diff and never
 * withhold a security/correctness finding — no matter what the PR text claims.
 */

describe('taskLine', () => {
  const pull = { number: 3, title: 'test: vulnerable fixture', author: 'burnjohn' } as never;

  it('names the PR being reviewed', () => {
    const line = taskLine(pull);
    expect(line).toContain('#3');
    expect(line).toContain('test: vulnerable fixture');
  });

  it('keeps the non-negotiable "never withhold security" rule', () => {
    const line = taskLine(pull);
    expect(line).toMatch(/never .*withhold .*(or downgrade )?.*security/i);
    expect(line).toMatch(/review the entire diff/i);
  });
});

describe('parseRunTargets', () => {
  it('keeps the legacy single-agent and all forms', () => {
    // AC-18: { agentId } and { all: true } stay valid.
    expect(parseRunTargets({ agentId: 'a1' })).toEqual({ kind: 'single', agentId: 'a1' });
    expect(parseRunTargets({ all: true })).toEqual({ kind: 'all' });
  });

  it('de-duplicates agentIds and keeps the first-seen order', () => {
    // AC-15: [b, a, b, a, c] becomes [b, a, c].
    expect(parseRunTargets({ agentIds: ['b', 'a', 'b', 'a', 'c'] })).toEqual({
      kind: 'multi',
      agentIds: ['b', 'a', 'c'],
    });
  });

  it.each([
    ['empty array', { agentIds: [] }],
    ['a string', { agentIds: 'x' }],
    ['an object', { agentIds: { 0: 'x' } }],
    ['null', { agentIds: null }],
    ['a non-string item', { agentIds: ['a', 7] }],
    ['an empty-string item', { agentIds: ['a', ''] }],
    ['agentId together', { agentIds: ['a'], agentId: 'b' }],
    ['all together', { agentIds: ['a'], all: true }],
    ['nothing at all', {}],
  ])('is invalid for %s', (_label, body) => {
    // AC-17: every malformed or mixed body is invalid, with a reason for the 400.
    const out = parseRunTargets(body);
    expect(out.kind).toBe('invalid');
  });
});
