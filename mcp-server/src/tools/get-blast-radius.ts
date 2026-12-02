import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getBlastRadius } from '../app/use-cases.js';
import type { ToolDeps } from '../app/ports.js';
import { BlastOutput, pr, repo, runTool } from './shared.js';

export const GET_BLAST_RADIUS_DESCRIPTION = `Impact map of a pull request from DevDigest's prebuilt code index (free, read-only, no LLM): the symbols the PR changes, their callers as file:line, and the HTTP endpoints and cron jobs those callers register. Call it before reviewing or merging a PR to see what else could break, or after get_findings to judge how far a finding reaches. If degraded is true the index is missing or partial; the reason says why: resync the repo in the web UI. Example: repo="acme/payments-api", pr=482.`;

export function registerGetBlastRadius(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get pull request blast radius',
      description: GET_BLAST_RADIUS_DESCRIPTION,
      inputSchema: { repo, pr },
      outputSchema: BlastOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args, extra) => runTool('get_blast_radius', () => getBlastRadius(deps, args, extra.signal)),
  );
}
