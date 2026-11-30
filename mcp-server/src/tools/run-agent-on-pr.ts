import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { runAgentOnPr } from '../app/use-cases.js';
import type { ToolDeps } from '../app/ports.js';
import { agent, Counts, Finding, pr, repo, runTool } from './shared.js';

export const RUN_AGENT_ON_PR_DESCRIPTION = `Run one DevDigest AI reviewer agent on a GitHub pull request and return the finished
code review: verdict, score, summary and findings sorted by severity. Does the whole
job itself: starts the review, waits for it and fetches the results.
Costs money (calls a paid LLM) and is rate-limited to 10 starts per minute. To read
a review that already exists, use get_findings instead (free).
Waits up to ~2 minutes. If the review is still running it returns status "running"
with a run_id; call get_findings with that run_id a minute later. The run is never
cancelled.
Example: repo="acme/payments-api", pr=482, agent="Security Reviewer".`;

export function registerRunAgentOnPr(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'run_agent_on_pr',
    {
      title: 'Run AI review on a pull request',
      description: RUN_AGENT_ON_PR_DESCRIPTION,
      inputSchema: { repo, pr, agent },
      // One object; fields are optional by status (no top-level union).
      outputSchema: {
        status: z.enum(['done', 'running']),
        run_id: z.string(),
        agent: z.string(),
        repo: z.string(),
        pr: z.number().int(),
        waited_s: z.number().optional(), // status="running"
        cost_usd: z.number().nullable().optional(),
        duration_ms: z.number().nullable().optional(),
        reviewed_at: z.string().optional(),
        verdict: z.string().optional(),
        score: z.number().nullable().optional(),
        summary: z.string().optional(),
        counts: Counts.optional(),
        total: z.number().int().optional(),
        returned: z.number().int().optional(),
        truncated: z.boolean().optional(),
        findings: z.array(Finding).optional(), // status="done"
        hint: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args, extra) => runTool('run_agent_on_pr', () => runAgentOnPr(deps, args, extra.signal)),
  );
}
