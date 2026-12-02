import { describe, expect, it } from 'vitest';
import { ToolError } from '../src/domain/errors.js';
import { checkPrRepo, isUuid, matchAgent, matchRepo, parsePr, parseRepo } from '../src/domain/resolve.js';
import { AGENTS, AGENT_GEN, AGENT_SEC } from './helpers.js';

const msg = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ToolError);
    return (e as Error).message;
  }
  throw new Error('did not throw');
};

describe('parseRepo', () => {
  it('parses owner/name', () => {
    expect(parseRepo(' acme/payments-api ')).toEqual({ owner: 'acme', name: 'payments-api', fullName: 'acme/payments-api' });
  });

  it.each(['acme', 'a/b/c', '/x', 'x/', 'ac me/x', 'a$/b', ''])('rejects %j with the owner/name hint', (bad) => {
    expect(msg(() => parseRepo(bad))).toBe(`repo must be "owner/name" (e.g. acme/payments-api); got "${bad}".`);
  });
});

describe('parsePr', () => {
  it.each([
    [482, 482],
    ['482', 482],
    ['#482', 482],
    [' #482 ', 482],
  ])('parses %j', (input, n) => {
    expect(parsePr(input)).toEqual({ number: n });
  });

  it('parses a GitHub PR URL and keeps its repo', () => {
    expect(parsePr('https://github.com/acme/payments-api/pull/482')).toEqual({ number: 482, urlRepo: 'acme/payments-api' });
    expect(parsePr('https://github.com/acme/payments-api/pull/482/files?x=1')).toEqual({
      number: 482,
      urlRepo: 'acme/payments-api',
    });
  });

  it.each([0, -1, 1.5, 'abc', '0', '#', 'https://example.com/acme/x/pull/1', 'https://github.com/acme/x/issues/1'])(
    'rejects garbage %j',
    (bad) => {
      expect(msg(() => parsePr(bad))).toBe(
        `pr must be a PR number (482), "#482" or a GitHub PR URL; got "${String(bad)}".`,
      );
    },
  );

  it('rejects a URL whose repo differs from repo (case-insensitive compare)', () => {
    const pr = parsePr('https://github.com/other/thing/pull/5');
    const repo = parseRepo('acme/payments-api');
    expect(msg(() => checkPrRepo(pr, repo))).toBe('pr URL points to other/thing, but repo is acme/payments-api. Use one repo.');
    expect(() => checkPrRepo(parsePr('https://github.com/ACME/Payments-API/pull/5'), repo)).not.toThrow();
    expect(() => checkPrRepo(parsePr(5), repo)).not.toThrow();
  });
});

describe('matchRepo', () => {
  const repos = [
    { id: '1', full_name: 'acme/payments-api' },
    { id: '2', full_name: 'acme/web' },
  ];
  it('matches case-insensitively', () => {
    expect(matchRepo(repos, parseRepo('ACME/Web')).id).toBe('2');
  });
  it('lists available repos when not connected', () => {
    expect(msg(() => matchRepo(repos, parseRepo('x/y')))).toBe(
      'Repo "x/y" is not connected in DevDigest. Available repos: acme/payments-api, acme/web. Add it in the web UI (http://localhost:3000) first.',
    );
    expect(msg(() => matchRepo([], parseRepo('x/y')))).toContain('Available repos: none.');
  });
});

describe('matchAgent', () => {
  it('matches by id', () => {
    expect(matchAgent(AGENTS, AGENT_GEN).name).toBe('General Reviewer');
  });
  it('matches by trimmed case-insensitive name', () => {
    expect(matchAgent(AGENTS, '  security REVIEWER ').id).toBe(AGENT_SEC);
  });
  it('not found lists names and points to list_agents', () => {
    expect(msg(() => matchAgent(AGENTS, 'nope'))).toBe(
      'Agent "nope" not found. Call list_agents (available: Security Reviewer, General Reviewer).',
    );
  });
  it('duplicate names give the ambiguous message with ids', () => {
    const dup = [...AGENTS, { id: 'x-id', name: 'security reviewer', model: 'm', enabled: true }];
    expect(msg(() => matchAgent(dup, 'Security Reviewer'))).toBe(
      `Agent name "Security Reviewer" matches 2 agents. Pass the id instead: Security Reviewer (${AGENT_SEC}), security reviewer (x-id).`,
    );
  });
});

describe('isUuid', () => {
  it('accepts uuids only', () => {
    expect(isUuid(AGENT_SEC)).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
  });
});
