/**
 * MCP server factory: registers the five tools on an McpServer. Transport-agnostic
 * (index.ts connects stdio; tests connect an in-memory transport).
 * No `_meta["anthropic/alwaysLoad"]`: tool definitions stay deferred in Claude Code.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolDeps } from './app/ports.js';
import { INSTRUCTIONS, SERVER_NAME, SERVER_VERSION } from './constants.js';
import { registerGetBlastRadius } from './tools/get-blast-radius.js';
import { registerGetConventions } from './tools/get-conventions.js';
import { registerGetFindings } from './tools/get-findings.js';
import { registerListAgents } from './tools/list-agents.js';
import { registerRunAgentOnPr } from './tools/run-agent-on-pr.js';

export function createDevDigestServer(deps: ToolDeps): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });
  registerListAgents(server, deps);
  registerRunAgentOnPr(server, deps);
  registerGetFindings(server, deps);
  registerGetConventions(server, deps);
  registerGetBlastRadius(server, deps);
  return server;
}
