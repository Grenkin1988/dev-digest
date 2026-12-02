import { describe, expect, it, vi } from 'vitest';
import { DevDigestApi, type FetchLike } from '../src/api/client.js';
import { ApiFailure } from '../src/domain/errors.js';

const BASE = 'http://127.0.0.1:3001';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const mk = (impl: FetchLike) => {
  const fetchFn = vi.fn(impl);
  return { api: new DevDigestApi(BASE, fetchFn), fetchFn };
};

const failure = async (p: Promise<unknown>): Promise<ApiFailure> => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiFailure);
    return e as ApiFailure;
  }
  throw new Error('did not reject');
};

describe('DevDigestApi', () => {
  it('uses the base URL, sends no Origin and parses the body', async () => {
    const { api, fetchFn } = mk(async () => json([{ id: 'r1', full_name: 'a/b', extra: 1 }]));
    await expect(api.listRepos()).resolves.toEqual([{ id: 'r1', full_name: 'a/b', extra: 1 }]);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(`${BASE}/repos`);
    const headers = Object.keys((init?.headers ?? {}) as Record<string, string>).map((h) => h.toLowerCase());
    expect(headers).not.toContain('origin');
    expect(init?.method).toBe('GET');
  });

  it('encodes ids and numbers in paths', async () => {
    const { api, fetchFn } = mk(async () => json([]));
    await api.listRuns('a/b c?x');
    expect(fetchFn.mock.calls[0]?.[0]).toBe(`${BASE}/pulls/a%2Fb%20c%3Fx/runs`);
  });

  it('POSTs the review body as JSON and returns runs', async () => {
    const { api, fetchFn } = mk(async () =>
      json({ pr_id: 'p', runs: [{ run_id: 'r', agent_id: 'a', agent_name: 'A' }], reviews: [] }),
    );
    await expect(api.startReview('p1', 'a1')).resolves.toEqual([{ run_id: 'r', agent_id: 'a', agent_name: 'A' }]);
    const init = fetchFn.mock.calls[0]?.[1];
    expect(fetchFn.mock.calls[0]?.[0]).toBe(`${BASE}/pulls/p1/review`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ agentId: 'a1' }));
    expect((init?.headers as Record<string, string>)['content-type']).toBe('application/json');
  });

  it('a rejected fetch becomes unreachable', async () => {
    const { api } = mk(async () => {
      throw new TypeError('fetch failed');
    });
    const f = await failure(api.listAgents());
    expect(f.kind).toBe('unreachable');
    expect(f.baseUrl).toBe(BASE);
  });

  it('a timeout/abort becomes unreachable', async () => {
    const api = new DevDigestApi(
      BASE,
      (_u, init) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        }),
      10,
    );
    expect((await failure(api.listAgents())).kind).toBe('unreachable');
  });

  it('the caller abort signal is propagated', async () => {
    const ctl = new AbortController();
    const api = new DevDigestApi(
      BASE,
      (_u, init) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        }),
    );
    const p = failure(api.listAgents(ctl.signal));
    ctl.abort();
    expect((await p).kind).toBe('unreachable');
  });

  it.each([
    [404, 'not_found', 'Pull request not found'],
    [422, 'validation_error', 'bad input'],
    [429, 'rate_limited', 'slow down'],
    [500, 'internal', 'Internal error'],
  ])('maps a %i error envelope', async (status, code, message) => {
    const { api } = mk(async () => json({ error: { code, message } }, status));
    const f = await failure(api.listAgents());
    expect(f).toMatchObject({ kind: 'http', status, code, message });
  });

  it('a non-JSON error body falls back to statusText / HTTP status', async () => {
    const { api } = mk(async () => new Response('<html>boom</html>', { status: 502, statusText: 'Bad Gateway' }));
    const f = await failure(api.listAgents());
    expect(f).toMatchObject({ kind: 'http', status: 502, message: 'Bad Gateway' });
    expect(f.code).toBeUndefined();
  });

  it('a non-JSON 200 body is an invalid_response', async () => {
    const { api } = mk(async () => new Response('not json', { status: 200 }));
    expect((await failure(api.listAgents())).kind).toBe('invalid_response');
  });

  it('a schema mismatch is an invalid_response naming the path', async () => {
    const { api } = mk(async () => json([{ id: 'r1' }]));
    const f = await failure(api.listRepos());
    expect(f.kind).toBe('invalid_response');
    expect(f.message).toContain('GET /repos');
    expect(f.message).toContain('full_name');
  });

  describe('getBlast', () => {
    const wire = {
      changed_symbols: [{ name: 'a', file: 'a.ts', kind: 'function', extra: 1 }],
      downstream: [],
      summary: 's',
      degraded: false,
      reason: null,
      indexed_sha: 'abc',
      stats: { symbols: 1, callers: 0, endpoints: 0, crons: 0 },
      other_endpoints: [],
    };

    it('GETs /pulls/:id/blast with the id encoded and returns the parsed body', async () => {
      const { api, fetchFn } = mk(async () => json(wire));
      await expect(api.getBlast('p 1/x')).resolves.toMatchObject({ summary: 's', indexed_sha: 'abc' });
      expect(fetchFn.mock.calls[0]?.[0]).toBe(`${BASE}/pulls/p%201%2Fx/blast`);
      expect(fetchFn.mock.calls[0]?.[1]?.method).toBe('GET');
    });

    it('a body missing required fields is an invalid_response naming the path', async () => {
      const { api } = mk(async () => json({ summary: 's' }));
      const f = await failure(api.getBlast('p1'));
      expect(f.kind).toBe('invalid_response');
      expect(f.message).toContain('GET /pulls/p1/blast');
    });
  });
});
