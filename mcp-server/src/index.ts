/**
 * Composition root: the only place that wires concrete instances.
 * stdout carries the MCP protocol — every log line goes to stderr.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { setTimeout as delay } from 'node:timers/promises';
import { DevDigestApi } from './api/client.js';
import type { Sleep } from './app/ports.js';
import { loadConfig } from './config.js';
import { createDevDigestServer } from './server.js';

const sleep: Sleep = async (ms, signal) => {
  await delay(ms, undefined, signal ? { signal } : undefined);
};

async function main(): Promise<void> {
  const config = loadConfig();
  const server = createDevDigestServer({
    api: new DevDigestApi(config.apiUrl, (input, init) => fetch(input, init)),
    settings: { waitMs: config.waitMs, pollMs: config.pollMs },
    sleep,
    now: Date.now,
  });
  await server.connect(new StdioServerTransport());
  console.error(`[devdigest-mcp] ready on stdio (API ${config.apiUrl}, wait ${config.waitMs} ms)`);
}

main().catch((err: unknown) => {
  console.error('[devdigest-mcp] failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
