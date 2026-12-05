/**
 * Project Context folder HTTP module (SPEC-01).
 *
 *   GET  /repos/:id/context?q=               → doc list (or "not_available")
 *   GET  /repos/:id/context/doc?path=        → one doc's text for the preview
 *   GET  /repos/:id/context/index            → doc-index status
 *   POST /repos/:id/context/reindex          → start the manual re-index (202)
 *   GET  /agents/:id/repos/:repoId/context   → the agent's attached docs + inherited ones
 *   PUT  /agents/:id/repos/:repoId/context   → replace the agent's ordered list
 *   GET  /skills/:id/repos/:repoId/context   → the skill's attached docs
 *   PUT  /skills/:id/repos/:repoId/context   → replace the skill's ordered list
 *
 * Every route answers 404 for a repo, agent or skill outside the caller's workspace.
 * The plugin also registers the `project-context.reindex` job handler.
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AgentProjectContext,
  IndexStatus,
  ProjectDocList,
  ProjectDocListQuery,
  ProjectDocPreview,
  ProjectDocPreviewQuery,
  SkillProjectContext,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

const OwnerRepoParams = z.object({ id: z.string().uuid(), repoId: z.string().uuid() });

/**
 * Transport shape of a save. The count (AC-59) and every path's validity (AC-13) are
 * checked by the service, which answers 400 with the offending paths; a stricter
 * schema here would turn those into 422.
 */
const SaveBody = z.object({ paths: z.array(z.string()) });

export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.projectContextService;
  service.registerJobHandlers();

  app.get(
    '/repos/:id/context',
    { schema: { params: IdParams, querystring: ProjectDocListQuery, response: { 200: ProjectDocList } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listDocs(workspaceId, req.params.id, req.query.q);
    },
  );

  app.get(
    '/repos/:id/context/doc',
    { schema: { params: IdParams, querystring: ProjectDocPreviewQuery, response: { 200: ProjectDocPreview } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.previewDoc(workspaceId, req.params.id, req.query.path);
    },
  );

  app.get(
    '/repos/:id/context/index',
    { schema: { params: IdParams, response: { 200: IndexStatus } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getIndexStatus(workspaceId, req.params.id);
    },
  );

  app.post(
    '/repos/:id/context/reindex',
    { schema: { params: IdParams, response: { 202: IndexStatus } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const status = await service.requestReindex(workspaceId, req.params.id);
      reply.code(202);
      return status;
    },
  );

  app.get(
    '/agents/:id/repos/:repoId/context',
    { schema: { params: OwnerRepoParams, response: { 200: AgentProjectContext } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getAgentContext(workspaceId, req.params.id, req.params.repoId);
    },
  );

  app.put(
    '/agents/:id/repos/:repoId/context',
    { schema: { params: OwnerRepoParams, body: SaveBody, response: { 200: AgentProjectContext } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.setAgentContext(workspaceId, req.params.id, req.params.repoId, req.body.paths);
    },
  );

  app.get(
    '/skills/:id/repos/:repoId/context',
    { schema: { params: OwnerRepoParams, response: { 200: SkillProjectContext } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getSkillContext(workspaceId, req.params.id, req.params.repoId);
    },
  );

  app.put(
    '/skills/:id/repos/:repoId/context',
    { schema: { params: OwnerRepoParams, body: SaveBody, response: { 200: SkillProjectContext } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.setSkillContext(workspaceId, req.params.id, req.params.repoId, req.body.paths);
    },
  );
}
