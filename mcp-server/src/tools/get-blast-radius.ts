import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getBlastRadius } from '../app/use-cases.js';
import type { ToolDeps } from '../app/ports.js';
import { pr, repo, runTool } from './shared.js';

export const GET_BLAST_RADIUS_DESCRIPTION = `Blast radius / impact map of a pull request: which files, symbols and callers depend
on the changed code. NOT IMPLEMENTED YET; always returns an error. Use get_findings
for this PR instead.`;

/**
 * Stub (M4 homework). The input signature is final; add an outputSchema together
 * with the implementation (none now, so isError results are never schema-validated).
 */
export function registerGetBlastRadius(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get pull request blast radius (not implemented)',
      description: GET_BLAST_RADIUS_DESCRIPTION,
      inputSchema: { repo, pr },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => runTool('get_blast_radius', () => getBlastRadius(deps, args)),
  );
}
