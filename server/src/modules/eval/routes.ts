/**
 * Eval pipeline HTTP module (SPEC-03).
 *
 *   GET    /findings/:id/eval-case-draft → a pre-filled case from a finding (saves nothing)
 *   GET    /agents/:id/eval-cases        → the agent's cases, each with its last result
 *   POST   /agents/:id/eval-cases        → create a case (bumps the dataset version)
 *   GET    /eval-cases/:id               → one case
 *   PUT    /eval-cases/:id               → edit a case (bumps the dataset version)
 *   DELETE /eval-cases/:id               → delete a case (bumps the version, keeps past results)
 *   POST   /agents/:id/eval-runs         → snapshot + queue a full run (202), executed in process
 *   GET    /agents/:id/eval-runs         → run history, newest first
 *   GET    /eval-runs/:id                → one run with its case results
 *
 * Bodies are transport-loose (`z.unknown()`): the service validates them with the strict
 * contract schemas so every failure is a 400 with `error.details` (a zod body failure at
 * the route would be 422). Every id is checked against the caller's workspace (404).
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalCaseDeleteResponse,
  EvalCaseDraft,
  EvalCaseDto,
  EvalCaseListResponse,
  EvalRunStartResponse,
  EvalSuiteRunDetail,
  EvalSuiteRunListResponse,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

const LooseBody = z.unknown();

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
      return service.listCases(workspaceId, req.params.id);
    },
  );

  app.post(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, body: LooseBody, response: { 201: EvalCaseDto } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const created = await service.createCase(workspaceId, req.params.id, req.body);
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
      const started = await service.startRun(workspaceId, req.params.id, req.body);
      reply.code(202);
      return started;
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, response: { 200: EvalSuiteRunListResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listRuns(workspaceId, req.params.id);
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
}
