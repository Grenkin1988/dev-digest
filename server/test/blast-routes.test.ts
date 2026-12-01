import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { BlastRadius } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { NotFoundError } from '../src/platform/errors.js';
import { BlastService } from '../src/modules/blast/service.js';
import type { BlastDeps } from '../src/modules/blast/deps.js';
import type { BlastIndexState, BlastInput } from '../src/modules/blast/types.js';
import { BlastRadiusResponse } from '../src/modules/blast/schemas.js';
import { fakeAuth } from './fake-auth.js';

/**
 * Hermetic: a real BlastService over in-memory deps injected through
 * ContainerOverrides, so routing, the zod serializer and the error handler are real.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const PR_ID = '11111111-1111-4111-8111-111111111111';
const REPO_ID = 'repo-1';

const BLAST: BlastInput = {
  changedSymbols: [{ file: 'src/ctx.ts', name: 'getContext', kind: 'function' }],
  callers: [
    { file: 'src/routes.ts', symbol: 'routes', viaSymbol: 'getContext', line: 12, rank: 0.8 },
    { file: 'src/ctx.ts', symbol: 'self', viaSymbol: 'getContext', line: 2, rank: 0.9 },
  ],
  impactedEndpoints: ['GET /agents', 'GET /health'],
  factsByFile: { 'src/routes.ts': { endpoints: ['GET /agents'], crons: ['job:x'] } },
  degraded: false,
};

let blast: BlastInput;
let state: BlastIndexState;
const blastRadius = vi.fn();
const info = vi.fn();

function makeDeps(): BlastDeps {
  return {
    async pullRepoId(_ws, prId) {
      return prId === PR_ID ? REPO_ID : undefined;
    },
    async pullFiles(_ws, prId) {
      if (prId !== PR_ID) throw new NotFoundError('Pull request not found');
      return [{ path: 'src/ctx.ts' }];
    },
    async blastRadius(repoId, files) {
      blastRadius(repoId, files);
      return blast;
    },
    async indexState() {
      return state;
    },
    repoIntelEnabled: true,
    now: () => 1000,
    log: { info },
  };
}

let app: FastifyInstance;
beforeEach(async () => {
  blast = BLAST;
  state = { status: 'full', lastIndexedSha: 'abc123' };
  blastRadius.mockReset();
  info.mockReset();
  app = await buildApp({
    config,
    overrides: { auth: fakeAuth, blastService: new BlastService(makeDeps()) },
  });
});
afterEach(async () => {
  await app.close();
});

describe('GET /pulls/:id/blast', () => {
  it('returns a body that parses as BlastRadius and BlastRadiusResponse, reading the facade once', async () => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/blast` });
    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(() => BlastRadius.parse(json)).not.toThrow();
    const body = BlastRadiusResponse.parse(json);
    expect(body).toMatchObject({
      degraded: false,
      reason: null,
      indexed_sha: 'abc123',
      other_endpoints: ['GET /health'],
      stats: { symbols: 1, callers: 1, endpoints: 2, crons: 1 },
    });
    expect(body.downstream).toEqual([
      {
        symbol: 'getContext',
        callers: [{ name: 'routes', file: 'src/routes.ts', line: 12 }],
        endpoints_affected: ['GET /agents'],
        crons_affected: ['job:x'],
      },
    ]);
    expect(blastRadius).toHaveBeenCalledTimes(1);
    expect(blastRadius).toHaveBeenCalledWith(REPO_ID, ['src/ctx.ts']);
  });

  it('logs the persistent-index read', async () => {
    await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/blast` });
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({ prId: PR_ID, repoId: REPO_ID, source: 'persistent-index', indexState: 'full' }),
      'blast: read prebuilt index',
    );
  });

  it('passes a partial index through as degraded 200 with data kept', async () => {
    state = { status: 'partial', lastIndexedSha: 'abc123' };
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/blast` });
    expect(res.statusCode).toBe(200);
    const body = BlastRadiusResponse.parse(res.json());
    expect(body.degraded).toBe(true);
    expect(body.reason).toBe('index_partial');
    expect(body.downstream).toHaveLength(1);
    expect(info).toHaveBeenCalledWith(expect.anything(), 'blast: degraded (index_partial)');
  });

  it('logs the ripgrep fallback and returns a null indexed_sha for an empty sha', async () => {
    blast = { ...BLAST, degraded: true, reason: 'no_data', factsByFile: undefined };
    state = { status: 'degraded', lastIndexedSha: '' };
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/blast` });
    const body = BlastRadiusResponse.parse(res.json());
    expect(body).toMatchObject({ degraded: true, reason: 'no_data', indexed_sha: null });
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'ripgrep-fallback' }),
      'blast: degraded (no_data)',
    );
  });

  it('unknown pull -> 404 not_found', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/pulls/22222222-2222-4222-8222-222222222222/blast',
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
    expect(blastRadius).not.toHaveBeenCalled();
  });

  it('non-uuid id -> 422 validation_error', async () => {
    const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/blast' });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
  });
});
