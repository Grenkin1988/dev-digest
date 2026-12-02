import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getFindings } from '../app/use-cases.js';
import type { ToolDeps } from '../app/ports.js';
import { LIMITS, RESPONSE_FORMATS } from '../constants.js';
import { agent, pr, repo, ReviewResult, runTool, Severity } from './shared.js';

export const GET_FINDINGS_DESCRIPTION = `Get the verdict and findings of an existing DevDigest code review for a pull request,
without starting a new one (free, read-only). By default returns the latest finished
review of the PR. Pass agent to pick one reviewer's review, or the run_id returned by
run_agent_on_pr.
Set all_runs=true to also get runs[] (every finished run, newest first, a few findings
each) when comparing runs or agents; it cannot be combined with run_id.
Each finding has numeric start_line and end_line (null when unknown).
Findings are sorted by severity, then confidence; counts always cover the whole
review. Narrow the result with severity (that level and above) and limit. Use
response_format="detailed" only when you need rationale, suggestions or finding ids
(detailed returns at most 20 findings).
Example: repo="acme/payments-api", pr=482, severity="WARNING".`;

export function registerGetFindings(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_findings',
    {
      title: 'Get review findings for a pull request',
      description: GET_FINDINGS_DESCRIPTION,
      inputSchema: {
        repo,
        pr,
        agent: agent.optional(),
        run_id: z.string().uuid().optional().describe('Run id from run_agent_on_pr.'),
        all_runs: z
          .boolean()
          .default(false)
          .describe('List every finished run (newest first) in runs[]. Cannot be combined with run_id.'),
        severity: Severity.optional().describe('Minimum severity: this level and above.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(LIMITS.findingsMax)
          .default(LIMITS.findingsDefault)
          .describe(`Max findings returned (concise up to ${LIMITS.findingsMax}, detailed up to ${LIMITS.findingsDetailedMax}).`),
        response_format: z.enum(RESPONSE_FORMATS).default('concise'),
      },
      outputSchema: ReviewResult,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args, extra) => runTool('get_findings', () => getFindings(deps, args, extra.signal)),
  );
}
