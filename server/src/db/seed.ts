import { pathToFileURL } from 'node:url';
import 'dotenv/config';
import { createDb, type Db } from './client.js';
import * as t from './schema.js';
import { eq, and } from 'drizzle-orm';
import type { PrBriefRecord } from '@devdigest/shared';
import {
  GENERAL_REVIEWER_PROMPT,
  SECURITY_REVIEWER_PROMPT,
  PERFORMANCE_REVIEWER_PROMPT,
  TEST_QUALITY_REVIEWER_PROMPT,
  API_CONTRACT_REVIEWER_PROMPT,
} from './seed-prompts.js';
import { SEED_SKILLS } from './seed-skills.js';
import {
  SEED_EVAL_AGENT,
  SEED_EVAL_CASES,
  SEED_EVAL_V1_PROMPT,
  planSeedEval,
  scoreSeedRun,
} from './seed-evals.js';

/** Default provider/model for the built-in reviewer agents. */
const DEFAULT_PROVIDER = 'openrouter' as const;
const DEFAULT_MODEL = 'deepseek/deepseek-v4-flash';

/**
 * Seed the starter's demo data. Idempotent: re-running upserts the default
 * workspace/user and the demo fixtures.
 *
 * Seeds: default workspace + system user + membership, default settings,
 * demo repo (acme/payments-api), PR #482 with files/commits, a sample review
 * with a few findings, the five built-in agents (General + Security +
 * Performance + Test Quality + API Contract), all on the default openrouter/deepseek-v4-flash
 * provider+model, and the starter skills (see seed-skills.ts) linked to them.
 *
 * Later milestones populate the other tables (conventions, memory, eval, …)
 * once their features are built — they start empty here.
 */

export const DEFAULT_WORKSPACE_NAME = 'default';
export const SYSTEM_USER_EMAIL = 'you@local';

/** All-added patch of the seeded `src/config.ts` (4 additions): lets the diff view render lines 1-4. */
export const SEED_CONFIG_PATCH = [
  '@@ -0,0 +1,4 @@',
  '+export const RATE_LIMIT_WINDOW_MS = 60_000;',
  '+export const RATE_LIMIT_MAX = 100;',
  '+export const RATE_LIMIT_BURST = 20;',
  '+export const TRUST_PROXY = true;',
].join('\n');

/** The seeded brief of PR #482. Bound to the seeded head SHA, so it is not stale. */
export function seedPrBrief(headSha: string): PrBriefRecord {
  return {
    summary:
      'Adds a token-bucket rate limiter to the public API endpoints and wires it in through new config defaults.',
    risks: [
      {
        kind: 'security',
        title: 'Limiter can be bypassed behind a proxy',
        explanation: 'The limiter key may come from a client-controlled header when the proxy is trusted.',
        severity: 'high',
        refs: [{ file: 'src/middleware/ratelimit.ts', line_start: 1, line_end: 20 }],
      },
      {
        kind: 'configuration',
        title: 'Default limit may be too permissive',
        explanation: 'The new defaults allow bursts that could still overload the public endpoints.',
        severity: 'medium',
        refs: [{ file: 'src/config.ts', line_start: 2, line_end: 3 }],
      },
    ],
    review_focus: [
      { file: 'src/config.ts', line: 2, reason: 'default request limit' },
      { file: 'src/api/public/webhooks.ts', line: 10, reason: 'limiter wiring on a public route' },
    ],
    head_sha: headSha,
    generated_at: '2026-01-01T00:00:00.000Z',
    provider: 'openrouter',
    model: 'seed',
    tokens_in: null,
    tokens_out: null,
    cost_usd: null,
    inputs: [
      { kind: 'title', ref: 'title', tokens: 12, truncated: false, dropped: false },
      { kind: 'files', ref: '4', tokens: 60, truncated: false, dropped: false },
    ],
    missing: [{ input: 'intent', reason: 'not_derived' }],
    dropped: { risks: 0, review_focus: 0 },
  };
}

export async function seed(db: Db): Promise<{ workspaceId: string; userId: string }> {
  // ---- workspace + user (no-auth defaults) ----
  let [ws] = await db
    .select()
    .from(t.workspaces)
    .where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
  if (!ws) {
    [ws] = await db
      .insert(t.workspaces)
      .values({ name: DEFAULT_WORKSPACE_NAME })
      .returning();
  }
  const workspaceId = ws!.id;

  let [user] = await db.select().from(t.users).where(eq(t.users.email, SYSTEM_USER_EMAIL));
  if (!user) {
    [user] = await db
      .insert(t.users)
      .values({ email: SYSTEM_USER_EMAIL, name: 'You' })
      .returning();
  }
  const userId = user!.id;

  await db
    .insert(t.workspaceMembers)
    .values({ workspaceId, userId, role: 'owner' })
    .onConflictDoNothing();

  // ---- default settings ----
  const defaultSettings: Record<string, unknown> = {
    polling_interval_min: 5,
    theme: 'dark',
    density: 'regular',
    sync_to_folder: true,
  };
  for (const [key, value] of Object.entries(defaultSettings)) {
    await db
      .insert(t.settings)
      .values({ workspaceId, userId, key, value })
      .onConflictDoNothing();
  }

  // ---- demo repo (acme/payments-api) ----
  let [repo] = await db
    .select()
    .from(t.repos)
    .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, 'acme/payments-api')));
  if (!repo) {
    [repo] = await db
      .insert(t.repos)
      .values({
        workspaceId,
        owner: 'acme',
        name: 'payments-api',
        fullName: 'acme/payments-api',
        defaultBranch: 'main',
        clonePath: null,
        createdBy: userId,
      })
      .returning();
  }
  const repoId = repo!.id;

  // ---- PR #482 (rate limiting) ----
  let [pr] = await db
    .select()
    .from(t.pullRequests)
    .where(and(eq(t.pullRequests.repoId, repoId), eq(t.pullRequests.number, 482)));
  if (!pr) {
    [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: 482,
        title: 'Add rate limiting to public API endpoints',
        author: 'marisa.koch',
        branch: 'feat/rate-limit-public',
        base: 'main',
        headSha: 'a1b2c3d4e5f6',
        additions: 247,
        deletions: 38,
        filesCount: 9,
        status: 'needs_review',
        body: 'Add rate limiting to public API endpoints to prevent abuse from unauthenticated clients.',
      })
      .returning();

    // pr_files (subset)
    await db.insert(t.prFiles).values([
      { prId: pr!.id, path: 'src/middleware/ratelimit.ts', additions: 84, deletions: 0 },
      { prId: pr!.id, path: 'src/api/public/webhooks.ts', additions: 31, deletions: 6 },
      { prId: pr!.id, path: 'src/config.ts', additions: 4, deletions: 0, patch: SEED_CONFIG_PATCH },
      { prId: pr!.id, path: 'src/api/users.ts', additions: 7, deletions: 2 },
    ]);

    // pr_commits
    await db.insert(t.prCommits).values({
      prId: pr!.id,
      sha: 'a1b2c3d4e5f6',
      message: 'Add token-bucket rate limiter',
      author: 'marisa.koch',
    });

    // a sample review + findings so the PR shows results before the first run
    const [review] = await db
      .insert(t.reviews)
      .values({
        workspaceId,
        prId: pr!.id,
        kind: 'review',
        verdict: 'request_changes',
        summary:
          'Solid middleware approach, but a Stripe secret key is committed in plaintext and the user-list endpoint introduces an N+1 query under the new limiter.',
        score: 61,
        model: 'seed',
      })
      .returning();

    await db.insert(t.findings).values([
      {
        reviewId: review!.id,
        file: 'src/config.ts',
        startLine: 12,
        endLine: 12,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded Stripe secret key in commit',
        rationale: 'Line 12 contains a literal `sk_live_` Stripe secret key.',
        suggestion: 'Move to env var and rotate the key immediately.',
        confidence: 0.98,
      },
      {
        reviewId: review!.id,
        file: 'src/api/users.ts',
        startLine: 45,
        endLine: 52,
        severity: 'WARNING',
        category: 'perf',
        title: 'N+1 query in user list endpoint',
        rationale: 'Loop issues one query per user → N+1.',
        suggestion: 'Use a single IN query and group in memory.',
        confidence: 0.86,
      },
    ]);
  }

  // ---- cached PR brief for PR #482 (SPEC-02; powers the e2e flow, no model call) ----
  await db
    .insert(t.prBrief)
    .values({ prId: pr!.id, json: seedPrBrief(pr!.headSha) })
    .onConflictDoNothing({ target: t.prBrief.prId });

  // ---- built-in agents (the five starter presets) ----
  // Prompt bodies live in ./seed-prompts.ts (mirrored in docs/agent-prompts/*.md).
  const seedAgents: Array<typeof t.agents.$inferInsert> = [
    {
      workspaceId,
      name: 'General Reviewer',
      description: 'Reviews a PR diff for bugs, correctness, and clarity.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: GENERAL_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: 'Security Reviewer',
      description: 'Flags secrets, injection, SSRF and the lethal trifecta before merge.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: SECURITY_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: 'Performance Reviewer',
      description: 'Catches N+1 queries, missing indexes, and hot-path allocations.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: PERFORMANCE_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: 'Test Quality Reviewer',
      description: 'Checks test quality: uncovered branches, missing corner cases, over-mocking and flakes.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: TEST_QUALITY_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: 'API Contract Reviewer',
      description: 'Flags breaking API changes: removed or renamed fields and routes, response-shape drift, missing version bumps and deprecations.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: API_CONTRACT_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
  ];
  for (const a of seedAgents) {
    const [existing] = await db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, a.name)));
    if (!existing) await db.insert(t.agents).values(a);
  }

  // ---- starter skills (idempotent by name) + links ----
  // Each skill gets version 1 in skill_versions. A skill is linked to its agent
  // only when it was created in this run, so re-seeding never undoes a user's
  // re-linking or reordering done in the UI.
  const agentIdByName = new Map<string, string>();
  for (const a of await db.select().from(t.agents).where(eq(t.agents.workspaceId, workspaceId))) {
    agentIdByName.set(a.name, a.id);
  }
  const nextOrder = new Map<string, number>();
  for (const sk of SEED_SKILLS) {
    const [existing] = await db
      .select()
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.name, sk.name)));
    if (existing) continue;
    const [row] = await db
      .insert(t.skills)
      .values({
        workspaceId,
        name: sk.name,
        description: sk.description,
        type: sk.type,
        source: 'manual',
        body: sk.body,
        enabled: true,
        version: 1,
      })
      .returning();
    await db.insert(t.skillVersions).values({
      skillId: row!.id,
      version: 1,
      body: sk.body,
      description: sk.description,
      message: 'Initial version',
    });
    const agentId = agentIdByName.get(sk.agent);
    if (agentId) {
      const order = nextOrder.get(agentId) ?? 0;
      nextOrder.set(agentId, order + 1);
      await db.insert(t.agentSkills).values({ agentId, skillId: row!.id, order });
    }
  }

  await seedEvalFixture(db, workspaceId, agentIdByName.get(SEED_EVAL_AGENT));

  return { workspaceId, userId };
}

/**
 * Eval fixture (SPEC-03) for the built-in Security Reviewer: agent versions 1 (older
 * baseline prompt) and 2 (current), the curated cases with their dataset version, and two
 * `done` runs scored from canned findings (no model call). Idempotent through
 * `planSeedEval`: it never adds or changes version rows of an agent that has them.
 */
async function seedEvalFixture(db: Db, workspaceId: string, agentId: string | undefined): Promise<void> {
  if (!agentId) return;
  const [agent] = await db.select().from(t.agents).where(eq(t.agents.id, agentId));
  if (!agent) return;
  const versionRows = await db.select({ v: t.agentVersions.version }).from(t.agentVersions).where(eq(t.agentVersions.agentId, agentId));
  const caseRows = await db
    .select({ id: t.evalCases.id })
    .from(t.evalCases)
    .where(and(eq(t.evalCases.ownerKind, 'agent'), eq(t.evalCases.ownerId, agentId)));
  const plan = planSeedEval({ hasVersionRows: versionRows.length > 0, caseCount: caseRows.length });

  const links = await db.select().from(t.agentSkills).where(eq(t.agentSkills.agentId, agentId));
  const skillIds = links.sort((a, b) => a.order - b.order).map((l) => l.skillId);
  if (plan.versions) {
    const config = {
      provider: agent.provider,
      model: agent.model,
      output_schema: agent.outputSchema,
      strategy: agent.strategy,
      ci_fail_on: agent.ciFailOn,
      repo_intel: agent.repoIntel,
    };
    await db.insert(t.agentVersions).values([
      { agentId, version: 1, configJson: { ...config, system_prompt: SEED_EVAL_V1_PROMPT, skills: [] } },
      { agentId, version: 2, configJson: { ...config, system_prompt: agent.systemPrompt, skills: skillIds } },
    ]);
    await db.update(t.agents).set({ version: 2 }).where(eq(t.agents.id, agentId));
  }

  const caseIds = new Map<string, string>();
  if (plan.cases) {
    for (const c of SEED_EVAL_CASES) {
      const [row] = await db
        .insert(t.evalCases)
        .values({
          workspaceId,
          ownerKind: 'agent',
          ownerId: agentId,
          name: c.name,
          inputDiff: c.diff,
          inputMeta: c.meta,
          expectedOutput: c.expected,
          notes: null,
        })
        .returning({ id: t.evalCases.id });
      caseIds.set(c.name, row!.id);
    }
    await db
      .insert(t.evalDatasets)
      .values({ workspaceId, ownerKind: 'agent', ownerId: agentId, version: SEED_EVAL_CASES.length })
      .onConflictDoUpdate({
        target: [t.evalDatasets.ownerKind, t.evalDatasets.ownerId],
        set: { version: SEED_EVAL_CASES.length },
      });
  }

  if (!plan.runs) {
    console.log(`eval seed: runs skipped (agent has version rows or cases already); versions=${plan.versions} cases=${plan.cases}`);
    return;
  }
  const skillRows = skillIds.length > 0 ? await db.select().from(t.skills).where(eq(t.skills.workspaceId, workspaceId)) : [];
  const linkedSkills = skillIds.flatMap((id) => skillRows.filter((s) => s.id === id));
  const hourMs = 3_600_000;
  for (const [which, agentVersion, createdAgoH] of [['v1', 1, 2], ['v2', 2, 1]] as const) {
    const run = scoreSeedRun(which);
    const skills = which === 'v2' ? linkedSkills : [];
    const createdAt = new Date(Date.now() - createdAgoH * hourMs);
    const [row] = await db
      .insert(t.evalSuiteRuns)
      .values({
        workspaceId,
        ownerKind: 'agent',
        ownerId: agentId,
        scope: 'full',
        status: run.status,
        progressDone: SEED_EVAL_CASES.length,
        progressTotal: SEED_EVAL_CASES.length,
        datasetVersion: SEED_EVAL_CASES.length,
        agentVersion,
        skillVersions: skills.map((s) => ({ skill_id: s.id, version: s.version })),
        provider: agent.provider,
        model: agent.model,
        strategy: agent.strategy,
        snapshot: {
          systemPrompt: which === 'v1' ? SEED_EVAL_V1_PROMPT : agent.systemPrompt,
          strategy: agent.strategy,
          skills: skills.map((s) => ({ id: s.id, version: s.version, name: s.name, description: s.description, body: s.body })),
          cases: SEED_EVAL_CASES.map((c) => ({
            id: caseIds.get(c.name) ?? '',
            name: c.name,
            inputDiff: c.diff,
            inputMeta: c.meta,
            expectedOutput: c.expected,
          })),
        },
        recall: run.aggregate.recall,
        precision: run.aggregate.precision,
        citationAccuracy: run.aggregate.citationAccuracy,
        invalidCitations: run.aggregate.invalidCitations,
        passed: run.aggregate.passed,
        scored: run.aggregate.scored,
        costUsd: run.aggregate.costUsd,
        durationMs: run.aggregate.durationMs,
        createdAt,
        startedAt: createdAt,
        finishedAt: new Date(createdAt.getTime() + run.aggregate.durationMs),
      })
      .returning({ id: t.evalSuiteRuns.id });
    await db
      .insert(t.evalCaseResults)
      .values(run.results.map((r) => ({ ...r, runId: row!.id, caseId: caseIds.get(r.caseName) ?? null })));
  }
}

// CLI entrypoint
if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const handle = createDb(url);
  seed(handle.db)
    .then(async (r) => {
      console.log('✓ seeded', r);
      await handle.close();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('✗ seed failed:', err);
      await handle.close();
      process.exit(1);
    });
}
