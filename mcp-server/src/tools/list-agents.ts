import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listAgents } from '../app/use-cases.js';
import type { ToolDeps } from '../app/ports.js';
import { runTool } from './shared.js';

export const LIST_AGENTS_DESCRIPTION = `List the AI code-review agents configured in DevDigest (reviewer personas such as
General, Security, Performance). Returns each agent's id, name, model, short description
and whether it is enabled. Call this first to get a valid \`agent\` value for run_agent_on_pr or
get_findings. Free and read-only; takes no arguments.`;

export function registerListAgents(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'list_agents',
    {
      title: 'List reviewer agents',
      description: LIST_AGENTS_DESCRIPTION,
      outputSchema: {
        agents: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            model: z.string(),
            enabled: z.boolean(),
            description: z.string().nullable(),
          }),
        ),
        hint: z.string(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (extra) => runTool('list_agents', () => listAgents(deps, extra.signal)),
  );
}
