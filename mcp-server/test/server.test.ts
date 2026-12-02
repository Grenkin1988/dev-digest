import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiFailure } from '../src/domain/errors.js';
import { INSTRUCTIONS } from '../src/constants.js';
import { createDevDigestServer } from '../src/server.js';
import { GET_BLAST_RADIUS_DESCRIPTION } from '../src/tools/get-blast-radius.js';
import { GET_CONVENTIONS_DESCRIPTION } from '../src/tools/get-conventions.js';
import { GET_FINDINGS_DESCRIPTION } from '../src/tools/get-findings.js';
import { LIST_AGENTS_DESCRIPTION } from '../src/tools/list-agents.js';
import { RUN_AGENT_ON_PR_DESCRIPTION } from '../src/tools/run-agent-on-pr.js';
import { BlastOutput, ReviewResult } from '../src/tools/shared.js';
import { AGENT_SEC, deps, fakeApi, finding, review, RUN_ID } from './helpers.js';
import type { ApiPort } from '../src/app/ports.js';

const clients: Client[] = [];

async function connect(over: Partial<ApiPort> = {}) {
  const api = fakeApi(over);
  const server = createDevDigestServer(deps(api));
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(st), client.connect(ct)]);
  clients.push(client);
  return { client, api, server };
}

afterEach(async () => {
  while (clients.length) await clients.pop()?.close();
});

const text = (r: unknown): string => {
  const c = (r as { content: { type: string; text: string }[] }).content[0];
  return c?.text ?? '';
};

describe('tools/list', () => {
  it('exposes exactly the five tools with titles, descriptions and annotations', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const by = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(Object.keys(by).sort()).toEqual(
      ['get_blast_radius', 'get_conventions', 'get_findings', 'list_agents', 'run_agent_on_pr'],
    );

    expect(by.list_agents).toMatchObject({
      title: 'List reviewer agents',
      description: LIST_AGENTS_DESCRIPTION,
      annotations: { readOnlyHint: true, openWorldHint: false },
    });
    expect(by.run_agent_on_pr).toMatchObject({
      title: 'Run AI review on a pull request',
      description: RUN_AGENT_ON_PR_DESCRIPTION,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    });
    expect(by.get_findings).toMatchObject({
      title: 'Get review findings for a pull request',
      description: GET_FINDINGS_DESCRIPTION,
      annotations: { readOnlyHint: true, openWorldHint: false },
    });
    expect(by.get_conventions).toMatchObject({
      title: 'Get repository coding conventions',
      description: GET_CONVENTIONS_DESCRIPTION,
      annotations: { readOnlyHint: true, openWorldHint: false },
    });
    expect(by.get_blast_radius).toMatchObject({
      title: 'Get pull request blast radius',
      description: GET_BLAST_RADIUS_DESCRIPTION,
      annotations: { readOnlyHint: true, openWorldHint: false },
    });
  });

  it('descriptions are <= 1500 chars and carry an example (except list_agents/blast)', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    for (const t of tools) expect((t.description ?? '').length).toBeLessThanOrEqual(1500);
    for (const n of ['run_agent_on_pr', 'get_findings', 'get_conventions']) {
      expect(tools.find((t) => t.name === n)?.description).toContain('Example:');
    }
  });

  it('every outputSchema is a top-level object', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    for (const t of tools) {
      expect(t.outputSchema?.type, t.name).toBe('object');
      expect(t.outputSchema).not.toHaveProperty('anyOf');
    }
    expect(tools.filter((t) => t.outputSchema)).toHaveLength(5);
  });

  it('never sets alwaysLoad', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(JSON.stringify(tools)).not.toContain('alwaysLoad');
  });

  it('get_findings input schema: repo+pr required, defaults and bounds present', async () => {
    const { client } = await connect();
    const t = (await client.listTools()).tools.find((x) => x.name === 'get_findings');
    expect(t?.inputSchema.required?.sort()).toEqual(['pr', 'repo']);
    const props = t?.inputSchema.properties as Record<string, { default?: unknown; maximum?: number; enum?: string[] }>;
    expect(props.limit).toMatchObject({ default: 20, maximum: 30 });
    expect(props.response_format).toMatchObject({ default: 'concise', enum: ['concise', 'detailed'] });
  });
});

describe('instructions', () => {
  it('are the constant and <= 600 chars', async () => {
    const { client } = await connect();
    expect(client.getInstructions()).toBe(INSTRUCTIONS);
    expect(INSTRUCTIONS.length).toBeLessThanOrEqual(600);
  });
});

describe('callTool', () => {
  it('get_findings returns structuredContent matching the schema and equal text', async () => {
    const { client } = await connect({
      listReviews: async () => [
        review({
          findings: [finding({ severity: 'CRITICAL', title: 'Key' }), finding({ severity: 'WARNING', title: 'N+1' })],
        }),
      ],
    });
    const res = await client.callTool({ name: 'get_findings', arguments: { repo: 'acme/payments-api', pr: 482 } });
    expect(res.isError).toBeFalsy();
    const parsed = z.object(ReviewResult).safeParse(res.structuredContent);
    expect(parsed.success).toBe(true);
    expect(text(res)).toBe(JSON.stringify(res.structuredContent));
    expect(res.structuredContent).toMatchObject({ total: 2, verdict: 'request_changes', score: 61 });
    // seed-like size budget through the real protocol path
    expect(JSON.stringify(res.structuredContent).length).toBeLessThanOrEqual(2000);
  });

  it('applies input defaults (limit 20, concise) when args are omitted', async () => {
    const { client } = await connect({
      listReviews: async () => [review({ findings: Array.from({ length: 25 }, () => finding()) })],
    });
    const res = await client.callTool({ name: 'get_findings', arguments: { repo: 'acme/payments-api', pr: '#482' } });
    expect(res.structuredContent).toMatchObject({ total: 25, returned: 20, truncated: true });
  });

  it('list_agents works without arguments', async () => {
    const { client } = await connect();
    const res = await client.callTool({ name: 'list_agents', arguments: {} });
    expect(res.isError).toBeFalsy();
    expect((res.structuredContent as { agents: unknown[] }).agents).toHaveLength(2);
  });

  it('get_findings all_runs returns schema-valid structuredContent that includes runs', async () => {
    const { client } = await connect({
      listReviews: async () => [
        review({ id: 'o', run_id: 'run-old', created_at: '2026-01-01T00:00:00Z', findings: [finding({ title: 'Old' })] }),
        review({ id: 'n', run_id: 'run-new', created_at: '2026-02-01T00:00:00Z', findings: [finding({ title: 'New' })] }),
      ],
    });
    const res = await client.callTool({
      name: 'get_findings',
      arguments: { repo: 'acme/payments-api', pr: 482, all_runs: true },
    });
    expect(res.isError).toBeFalsy();
    expect(z.object(ReviewResult).safeParse(res.structuredContent).success).toBe(true);
    const runs = (res.structuredContent as { runs?: { run_id: string; findings: { start_line: number | null }[] }[] }).runs;
    expect(runs?.map((r) => r.run_id)).toEqual(['run-new', 'run-old']);
    expect(runs?.[0]?.findings[0]?.start_line).toBe(10);
    expect(text(res)).toBe(JSON.stringify(res.structuredContent));
  });

  it('get_findings rejects all_runs combined with run_id as isError', async () => {
    const { client } = await connect();
    const res = await client.callTool({
      name: 'get_findings',
      arguments: { repo: 'acme/payments-api', pr: 482, all_runs: true, run_id: RUN_ID },
    });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('cannot be combined');
  });

  it('list_agents output includes description', async () => {
    const { client } = await connect({
      listAgents: async () => [
        { id: AGENT_SEC, name: 'Security Reviewer', model: 'm1', enabled: true, description: 'Finds secrets.' },
        { id: 'a2', name: 'Bare', model: 'm2', enabled: true },
      ],
    });
    const res = await client.callTool({ name: 'list_agents', arguments: {} });
    expect(res.isError).toBeFalsy();
    const agents = (res.structuredContent as { agents: { name: string; description: string | null }[] }).agents;
    expect(agents.map((a) => a.description)).toEqual(['Finds secrets.', null]);
  });

  it('run_agent_on_pr returns a schema-valid done result', async () => {
    const { client } = await connect({
      listReviews: async () => [review({ run_id: RUN_ID, agent_id: AGENT_SEC, findings: [finding()] })],
    });
    const res = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'acme/payments-api', pr: 482, agent: 'Security Reviewer' },
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ status: 'done', run_id: RUN_ID });
  });

  it('get_conventions with an empty result is not an error and has total 0 + hint', async () => {
    const { client } = await connect();
    const res = await client.callTool({ name: 'get_conventions', arguments: { repo: 'acme/payments-api' } });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ total: 0, status: 'accepted' });
    expect((res.structuredContent as { hint?: string }).hint).toContain('Conventions tab');
  });

  it('get_blast_radius returns structuredContent matching the schema', async () => {
    const { client } = await connect();
    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'acme/payments-api', pr: 482 } });
    expect(res.isError).toBeFalsy();
    expect(z.object(BlastOutput).safeParse(res.structuredContent).success).toBe(true);
    expect(res.structuredContent).toMatchObject({ repo: 'acme/payments-api', pr: 482, degraded: false });
    expect(text(res)).toBe(JSON.stringify(res.structuredContent));
  });

  it('get_blast_radius passes a degraded, populated map through the protocol with a resync hint', async () => {
    const { client } = await connect({
      getBlast: async () => ({
        changed_symbols: [{ name: 'getContext', file: 'src/ctx.ts', kind: 'function' }],
        downstream: [
          {
            symbol: 'getContext',
            callers: [{ name: 'routes', file: 'src/routes.ts', line: 12 }],
            endpoints_affected: ['GET /agents'],
            crons_affected: [],
          },
        ],
        summary: '1 changed symbol reaches 1 caller, 1 endpoint and 0 crons.',
        degraded: true,
        reason: 'index_partial',
        indexed_sha: 'abc',
        stats: { symbols: 1, callers: 1, endpoints: 1, crons: 0 },
        other_endpoints: [],
      }),
    });
    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'acme/payments-api', pr: 482 } });
    expect(res.isError).toBeFalsy();
    expect(z.object(BlastOutput).safeParse(res.structuredContent).success).toBe(true);
    expect(res.structuredContent).toMatchObject({
      degraded: true,
      reason: 'index_partial',
      symbols: [{ name: 'getContext', callers: ['src/routes.ts:12 (routes)'], endpoints: ['GET /agents'] }],
    });
    expect((res.structuredContent as { hint?: string }).hint).toMatch(/resync/i);
    expect(text(res)).toBe(JSON.stringify(res.structuredContent));
  });

  it('an unreachable API becomes isError with the dev.sh hint (handler never throws)', async () => {
    const { client } = await connect({
      listRepos: async () => {
        throw new ApiFailure('unreachable', 'ECONNREFUSED', 'http://127.0.0.1:3001');
      },
    });
    const res = await client.callTool({ name: 'get_findings', arguments: { repo: 'acme/payments-api', pr: 1 } });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('./scripts/dev.sh');
  });

  it('a ToolError (no review) is isError with a next step', async () => {
    const { client } = await connect({ listReviews: async () => [] });
    const res = await client.callTool({ name: 'get_findings', arguments: { repo: 'acme/payments-api', pr: 482 } });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('Call run_agent_on_pr');
  });

  it('an unexpected exception is still an isError result', async () => {
    const { client } = await connect({
      listRepos: async () => {
        throw new Error('kaboom');
      },
    });
    const res = await client.callTool({ name: 'list_agents', arguments: {} }).then(async () =>
      client.callTool({ name: 'get_conventions', arguments: { repo: 'acme/payments-api' } }),
    );
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('kaboom');
  });

  it('rejects a non-uuid run_id at the protocol layer', async () => {
    const { client } = await connect();
    const res = await client
      .callTool({ name: 'get_findings', arguments: { repo: 'acme/payments-api', pr: 1, run_id: 'x/../y' } })
      .catch((e: unknown) => e);
    const failed = res instanceof Error || (res as { isError?: boolean }).isError === true;
    expect(failed).toBe(true);
  });
});
