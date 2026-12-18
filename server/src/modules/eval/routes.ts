/**
 * Eval pipeline HTTP module (SPEC-03).
 *
 *   GET    /findings/:id/eval-case-draft → a pre-filled case from a finding (saves nothing)
 *   GET    /agents/:id/eval-cases        → the agent's cases, each with its last result
 *   POST   /agents/:id/eval-cases        → create a case (bumps the dataset version)
 *   GET    /eval-cases/:id               → one case
 *   PUT    /eval-cases/:id               → edit a case (bumps the dataset version)
 *   DELETE /eval-cases/:id               → delete a case (bumps the version, keeps past results)
 *   POST   /agents/:id/eval-runs         → snapshot + queue a full run, or one case with `case_id` (202)
 *   GET    /agents/:id/eval-runs         → run history, newest first
 *   GET    /eval-runs/:id                → one run with its case results
 *   GET    /eval/overview                → one card per agent with cases + the 20 newest agent runs
 *   POST   /eval/run-all                 → one full run per eligible agent (202) + the skipped ones
 *   GET    /agents/:id/eval-dashboard    → tiles, trend, dataset changes and drop alerts (?days=)
 *   GET    /skills/:id/eval-cases        → the skill's cases, each with its last result
 *   POST   /skills/:id/eval-cases        → create a skill case
 *   POST   /skills/:id/eval-runs         → queue a skill run on a host agent, or one case (202)
 *   GET    /skills/:id/eval-runs         → the skill's run history, newest first
 *
 * Bodies are transport-loose (`z.unknown()`): the service validates them with the strict
 * contract schemas so every failure is a 400 with `error.details` (a zod body failure at
 * the route would be 422). Every id is checked against the caller's workspace (404).
 * The dashboard `days` query is loose for the same reason (a bad value is a 400, not a 422).
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalCaseDeleteResponse,
  EvalCaseDraft,
  EvalCaseDto,
  EvalCaseListResponse,
  EvalAgentDashboard,
  EvalOverview,
  EvalRunAllResponse,
  EvalRunStartResponse,
  EvalSuiteRunDetail,
  EvalSuiteRunListResponse,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

const LooseBody = z.unknown();
const LooseDashboardQuery = z.object({ days: z.unknown().optional() });

const agentOf = (id: string) => ({ kind: 'agent' as const, id });
const skillOf = (id: string) => ({ kind: 'skill' as const, id });

export default async function evalRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.evalService;

  app.get(
    '/findings/:id/eval-case-draft',
    { schema: { params: IdParams, response: { 200: EvalCaseDraft } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.draftFromFinding(workspaceId, req.params.id);
    },
  );

  app.get(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: EvalCaseListResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listCases(workspaceId, agentOf(req.params.id));
    },
  );

  app.post(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, body: LooseBody, response: { 201: EvalCaseDto } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const created = await service.createCase(workspaceId, agentOf(req.params.id), req.body);
      reply.code(201);
      return created;
    },
  );

  app.get(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 200: EvalCaseDto } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getCase(workspaceId, req.params.id);
    },
  );

  app.put(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: LooseBody, response: { 200: EvalCaseDto } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.updateCase(workspaceId, req.params.id, req.body);
    },
  );

  app.delete(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 200: EvalCaseDeleteResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.deleteCase(workspaceId, req.params.id);
    },
  );

  app.post(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, body: LooseBody, response: { 202: EvalRunStartResponse } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const started = await service.startRun(workspaceId, agentOf(req.params.id), req.body);
      reply.code(202);
      return started;
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, response: { 200: EvalSuiteRunListResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listRuns(workspaceId, agentOf(req.params.id));
    },
  );

  app.get(
    '/eval-runs/:id',
    { schema: { params: IdParams, response: { 200: EvalSuiteRunDetail } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getRun(workspaceId, req.params.id);
    },
  );

  app.get('/eval/overview', { schema: { response: { 200: EvalOverview } } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.overview(workspaceId);
  });

  app.post('/eval/run-all', { schema: { response: { 202: EvalRunAllResponse } } }, async (req, reply) => {
    const { workspaceId } = await getContext(container, req);
    const result = await service.runAll(workspaceId);
    reply.code(202);
    return result;
  });

  app.get(
    '/agents/:id/eval-dashboard',
    { schema: { params: IdParams, querystring: LooseDashboardQuery, response: { 200: EvalAgentDashboard } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.dashboard(workspaceId, req.params.id, req.query);
    },
  );

  app.get(
    '/skills/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: EvalCaseListResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listCases(workspaceId, skillOf(req.params.id));
    },
  );

  app.post(
    '/skills/:id/eval-cases',
    { schema: { params: IdParams, body: LooseBody, response: { 201: EvalCaseDto } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const created = await service.createCase(workspaceId, skillOf(req.params.id), req.body);
      reply.code(201);
      return created;
    },
  );

  app.post(
    '/skills/:id/eval-runs',
    { schema: { params: IdParams, body: LooseBody, response: { 202: EvalRunStartResponse } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const started = await service.startRun(workspaceId, skillOf(req.params.id), req.body);
      reply.code(202);
      return started;
    },
  );

  app.get(
    '/skills/:id/eval-runs',
    { schema: { params: IdParams, response: { 200: EvalSuiteRunListResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listRuns(workspaceId, skillOf(req.params.id));
    },
  );
}
