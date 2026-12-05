import { describe, it, expect, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { PrBriefResponse } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { ConfigError, ExternalServiceError } from '../src/platform/errors.js';
import { fakeAuth } from './fake-auth.js';
import { BRIEF_OUTPUT, HEAD, PR_ID, makeBriefHarness, structuredCalls } from './helpers/brief-harness.js';

/**
 * Hermetic route tests via app.inject(). `ContainerOverrides.briefService` injects a real
 * BriefService over in-memory deps, so routing, the zod serializer, the rate limiter and the
 * global error handler are the real ones while no database is touched.
 */
const testConfig = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const UNKNOWN = '22222222-2222-4222-8222-222222222222';

let app: FastifyInstance | undefined;

async function build(
  harness: ReturnType<typeof makeBriefHarness>,
  config: ReturnType<typeof testConfig> = testConfig(),
) {
  app = await buildApp({ config, overrides: { auth: fakeAuth, briefService: harness.service } });
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.restoreAllMocks();
});

describe('GET /pulls/:id/brief', () => {
  it('no brief yet -> 200 { brief: null, current_head_sha, stale: false } and no model call (AC-1)', async () => {
    const h = makeBriefHarness();
    const a = await build(h);
    const res = await a.inject({ method: 'GET', url: `/pulls/${PR_ID}/brief` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ brief: null, current_head_sha: HEAD, stale: false });
    expect(h.llm.calls).toHaveLength(0);
  });

  it('unknown pull -> 404 envelope (AC-23)', async () => {
    const h = makeBriefHarness();
    const a = await build(h);
    const res = await a.inject({ method: 'GET', url: `/pulls/${UNKNOWN}/brief` });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
  });

  it('non-uuid id -> 422 validation_error', async () => {
    const a = await build(makeBriefHarness());
    const res = await a.inject({ method: 'GET', url: '/pulls/not-a-uuid/brief' });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
  });
});

describe('POST /pulls/:id/brief', () => {
  it('generates, returns a PrBriefResponse, and a later GET returns the same brief (AC-1, AC-50)', async () => {
    const h = makeBriefHarness();
    const a = await build(h);
    const res = await a.inject({ method: 'POST', url: `/pulls/${PR_ID}/brief` });
    expect(res.statusCode).toBe(200);
    const body = PrBriefResponse.parse(res.json());
    expect(body).toMatchObject({ current_head_sha: HEAD, stale: false });
    expect(body.brief).toMatchObject({ summary: BRIEF_OUTPUT.summary, head_sha: HEAD });

    const calls = structuredCalls(h.llm).length;
    const again = await a.inject({ method: 'GET', url: `/pulls/${PR_ID}/brief` });
    expect(again.json().brief.summary).toBe(BRIEF_OUTPUT.summary);
    expect(structuredCalls(h.llm)).toHaveLength(calls);
  });

  it('unknown pull -> 404 and no model call (AC-23)', async () => {
    const h = makeBriefHarness();
    const a = await build(h);
    const res = await a.inject({ method: 'POST', url: `/pulls/${UNKNOWN}/brief` });
    expect(res.statusCode).toBe(404);
    expect(h.llm.calls).toHaveLength(0);
  });

  it('a failing model -> 502 external_service_error with no model text in the body (AC-8)', async () => {
    const h = makeBriefHarness();
    h.llm.completeStructured = async () => {
      throw new ExternalServiceError('bad reply', { raw: 'LEAKED MODEL OUTPUT' });
    };
    const a = await build(h);
    const res = await a.inject({ method: 'POST', url: `/pulls/${PR_ID}/brief` });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('external_service_error');
    expect(res.body).not.toContain('LEAKED');
    expect(h.repo.upserts).toBe(0);
  });

  it('a missing API key -> config_error, nothing stored and no model call (AC-24)', async () => {
    const h = makeBriefHarness({ model: new ConfigError('No API key for openrouter') });
    const a = await build(h);
    const res = await a.inject({ method: 'POST', url: `/pulls/${PR_ID}/brief` });
    expect(res.json().error.code).toBe('config_error');
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(h.llm.calls).toHaveLength(0);
    expect(h.repo.upserts).toBe(0);
  });

  it('the 11th POST in a minute gets 429 and does not reach the service (AC-15)', async () => {
    const h = makeBriefHarness();
    // the rate-limit plugin is not registered under NODE_ENV=test
    const dev = loadConfig({ ...process.env, NODE_ENV: 'development' } as NodeJS.ProcessEnv);
    const a = await build(h, dev);
    for (let i = 0; i < 10; i++) {
      const ok = await a.inject({ method: 'POST', url: `/pulls/${PR_ID}/brief` });
      expect(ok.statusCode).toBe(200);
    }
    const callsBefore = structuredCalls(h.llm).length;
    const limited = await a.inject({ method: 'POST', url: `/pulls/${PR_ID}/brief` });
    expect(limited.statusCode).toBe(429);
    expect(structuredCalls(h.llm)).toHaveLength(callsBefore);
    expect(h.repo.upserts).toBe(10);
  });
});
