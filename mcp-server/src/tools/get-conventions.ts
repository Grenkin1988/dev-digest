import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getConventions } from '../app/use-cases.js';
import type { ToolDeps } from '../app/ports.js';
import { CONVENTION_STATUSES, LIMITS } from '../constants.js';
import { repo, runTool } from './shared.js';

export const GET_CONVENTIONS_DESCRIPTION = `Get the coding conventions DevDigest extracted for a repository (naming, imports,
error handling, testing and similar rules), each with an example file path and a
confidence. By default only conventions the team accepted; pass
status="pending" | "rejected" | "all" to see others. Read-only. Use before writing
or reviewing code in that repo.
Example: repo="acme/payments-api".`;

export function registerGetConventions(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_conventions',
    {
      title: 'Get repository coding conventions',
      description: GET_CONVENTIONS_DESCRIPTION,
      inputSchema: {
        repo,
        status: z.enum(CONVENTION_STATUSES).default('accepted'),
        limit: z.number().int().min(1).max(LIMITS.conventionsMax).default(LIMITS.conventionsDefault),
      },
      outputSchema: {
        repo: z.string(),
        status: z.string(),
        last_scan_at: z.string().nullable(),
        total: z.number().int(),
        returned: z.number().int(),
        truncated: z.boolean(),
        conventions: z.array(
          z.object({
            rule: z.string(),
            category: z.string(),
            evidence_path: z.string().nullable(),
            confidence: z.number(),
          }),
        ),
        hint: z.string().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args, extra) => runTool('get_conventions', () => getConventions(deps, args, extra.signal)),
  );
}
