/**
 * multi-agent module (SPEC-05): read-only side of a multi-agent launch.
 *   GET /agents/estimates         → per-agent average time and cost (last 5 local runs)
 *   GET /multi-agent-runs/:id     → one multi-run: columns, totals, location groups
 *   GET /pulls/:id/multi-agent-runs → a PR's newest multi-runs (link targets for PR Detail)
 *
 * The launch is `POST /pulls/:id/review` with `agentIds` (reviews module).
 * An unknown or foreign multi-run id answers 404.
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AgentEstimate, MultiAgentRun, MultiRunSummary } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

export default async function multiAgentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.multiAgentService;

  // Static path: find-my-way ranks it above `/agents/:id`.
  app.get(
    '/agents/estimates',
    { schema: { response: { 200: z.array(AgentEstimate) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.estimates(workspaceId);
    },
  );

  app.get(
    '/multi-agent-runs/:id',
    { schema: { params: IdParams, response: { 200: MultiAgentRun } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.get(workspaceId, req.params.id);
    },
  );

  app.get(
    '/pulls/:id/multi-agent-runs',
    { schema: { params: IdParams, response: { 200: z.array(MultiRunSummary) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.latestForPr(workspaceId, req.params.id);
    },
  );
}
