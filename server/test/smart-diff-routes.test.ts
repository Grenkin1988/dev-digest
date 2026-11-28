import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { SmartDiffResponse } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { NotFoundError } from '../src/platform/errors.js';
import { SmartDiffService } from '../src/modules/smart-diff/service.js';
import type { SmartDiffDeps } from '../src/modules/smart-diff/deps.js';
import type { SmartDiffReview } from '../src/modules/smart-diff/types.js';
import { fakeAuth } from './fake-auth.js';

/**
 * Hermetic: a real SmartDiffService over in-memory deps injected through
 * ContainerOverrides, so routing, the zod serializer and the error handler are real.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const PR_ID = '11111111-1111-4111-8111-111111111111';

const FILES = [
  { path: 'src/config.ts', additions: 12, deletions: 3 },
  { path: 'src/config.test.ts', additions: 4, deletions: 0 },
  { path: 'src/index.ts', additions: 1, deletions: 0 },
  { path: 'docs/a.md', additions: 2, deletions: 0 },
  { path: 'pnpm-lock.yaml', additions: 50, deletions: 40 },
];

let reviews: SmartDiffReview[] = [];
const deps: SmartDiffDeps = {
  async pullFiles(_ws, prId) {
    if (prId !== PR_ID) throw new NotFoundError('Pull request not found');
    return FILES;
  },
  async reviewsForPull() {
    return reviews;
  },
};

let app: FastifyInstance;
beforeEach(async () => {
  reviews = [];
  app = await buildApp({
    config,
    overrides: { auth: fakeAuth, smartDiffService: new SmartDiffService(deps) },
  });
});
afterEach(async () => {
  await app.close();
});

describe('GET /pulls/:id/smart-diff', () => {
  it('returns all five roles in fixed order, with finding lines from the latest review', async () => {
    reviews = [
      {
        id: 'r1',
        agent_id: 'a1',
        kind: 'review',
        created_at: '2026-11-20T10:00:00Z',
        findings: [
          { file: 'src/config.ts', start_line: 12, dismissed_at: null },
          { file: 'src/config.ts', start_line: 7, dismissed_at: '2026-11-21T00:00:00Z' },
        ],
      },
    ];
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/smart-diff` });
    expect(res.statusCode).toBe(200);
    const body = SmartDiffResponse.parse(res.json());
    expect(body.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    expect(body.groups[0]!.files[0]).toMatchObject({ path: 'src/config.ts', finding_lines: [12] });
    expect(body.split_suggestion.total_lines).toBe(112);
  });

  it('works with zero reviews (finding_lines empty)', async () => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/smart-diff` });
    expect(res.statusCode).toBe(200);
    const body = SmartDiffResponse.parse(res.json());
    expect(body.groups.flatMap((g) => g.files).every((f) => f.finding_lines.length === 0)).toBe(true);
  });

  it('unknown pull -> 404 not_found', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/pulls/22222222-2222-4222-8222-222222222222/smart-diff',
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
  });

  it('non-uuid id -> 422 validation_error', async () => {
    const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/smart-diff' });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
  });
});
