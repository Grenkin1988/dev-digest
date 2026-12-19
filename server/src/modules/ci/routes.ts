/**
 * CI export + CI runs HTTP module (SPEC-05).
 *
 *   POST /agents/:id/export-ci        → the file set (`action:'files'`) or an install PR (`action:'open_pr'`)
 *   GET  /agents/:id/ci-installations → where the agent is installed
 *   GET  /ci/runs                     → ingested CI runs, newest first (50, or 20 with `agent_id`)
 *   POST /ci/runs/refresh             → ingest the newest runs of every installation
 *
 * The export body and the `agent_id` query are transport-loose (`z.unknown()`): the service
 * validates them so every failure is a 400 with a stable code, not a zod 422 (same
 * pattern as the eval module).
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CiExport, CiInstallation, CiRefreshResult, CiRun } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

const LooseBody = z.unknown();
const LooseRunsQuery = z.object({ agent_id: z.unknown().optional() });

export default async function ciRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.ciService;

  app.post(
    '/agents/:id/export-ci',
    { schema: { params: IdParams, body: LooseBody, response: { 200: CiExport } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.exportCi(workspaceId, req.params.id, req.body);
    },
  );

  app.get(
    '/agents/:id/ci-installations',
    { schema: { params: IdParams, response: { 200: z.array(CiInstallation) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listInstallations(workspaceId, req.params.id);
    },
  );

  app.get(
    '/ci/runs',
    { schema: { querystring: LooseRunsQuery, response: { 200: z.array(CiRun) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listRuns(workspaceId, req.query.agent_id);
    },
  );

  app.post('/ci/runs/refresh', { schema: { response: { 200: CiRefreshResult } } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.refreshRuns(workspaceId);
  });
}
