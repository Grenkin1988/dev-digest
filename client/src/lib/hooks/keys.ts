/* hooks/keys.ts — the ONE definition of every TanStack Query key.
   Queries, invalidations and prefetches all reference these factories, so a key
   can't drift between the screen that reads it and the screen that invalidates
   it. The VALUES are stable on purpose (other screens and tests depend on them,
   see client/INSIGHTS.md on ["pull", prId] and ["reviews", prId]); change a
   value only together with every consumer.

   Directive-free and React-free: safe to import from anywhere. */

type Id = string | number | null | undefined;

export const settingsKeys = {
  all: ["settings"] as const,
  secretsStatus: ["secrets-status"] as const,
};

export const repoKeys = {
  all: ["repos"] as const,
  intelState: (repoId: Id) => ["repo-intel-state", repoId] as const,
};

export const pullKeys = {
  /** Prefix of every repo's PR list (severity counters live on the list rows). */
  lists: ["pulls"] as const,
  list: (repoId: Id) => ["pulls", repoId] as const,
  detail: (prId: Id) => ["pull", prId] as const,
  /** Prefix of every by-number detail (the PR detail screen reads through this key). */
  byNumberAll: ["pull-by-number"] as const,
  byNumber: (repoId: Id, number: Id) => ["pull-by-number", repoId, number] as const,
  comments: (prId: Id) => ["pr-comments", prId] as const,
};

export const reviewKeys = {
  forPr: (prId: Id) => ["reviews", prId] as const,
  activeRuns: (prId: Id) => ["pr-active-runs", prId] as const,
  runs: (prId: Id) => ["pr-runs", prId] as const,
  trace: (runId: Id) => ["run-trace", runId] as const,
};

export const multiAgentKeys = {
  /** Per-agent time/cost estimates (Configure run). */
  estimates: ["agent-estimates"] as const,
  /** Prefix of every multi-run (finding actions invalidate it). */
  all: ["multi-run"] as const,
  run: (id: Id) => ["multi-run", id] as const,
  /** A PR's newest multi-runs (PR Detail's "Latest multi-agent run" link). */
  forPr: (prId: Id) => ["multi-run", "for-pr", prId] as const,
};

export const intentKeys = {
  /** Stored PR intent + staleness (Overview → Intent card). */
  forPr: (prId: Id) => ["pr-intent", prId] as const,
};

export const briefKeys = {
  /** Stored PR brief + staleness (Overview → PR Brief card). */
  forPr: (prId: Id) => ["brief", prId] as const,
};

export const smartDiffKeys = {
  /** Role-grouped files of a PR (Files changed tab). */
  forPr: (prId: Id) => ["smart-diff", prId] as const,
};

export const blastKeys = {
  /** Prefix of every PR's blast radius (a resync invalidates all of them). */
  all: ["blast"] as const,
  /** Blast radius of a PR (Overview → Blast radius card). */
  forPr: (prId: Id) => ["blast", prId] as const,
};

export const agentKeys = {
  all: ["agents"] as const,
  detail: (id: Id) => ["agent", id] as const,
  /** Prefix: invalidating it drops every provider's model list. */
  providerModelsAll: ["provider-models"] as const,
  providerModels: (provider: Id) => ["provider-models", provider] as const,
  /** Ordered skill links of one agent (agent editor → Skills tab). */
  skills: (id: Id) => ["agent-skills", id] as const,
  /** Config snapshots of one agent (which versions can be promoted). */
  versions: (id: Id) => ["agent-versions", id] as const,
};

export const skillKeys = {
  all: ["skills"] as const,
  detail: (id: Id) => ["skill", id] as const,
  /** Card-footer stats for every skill. */
  statsAll: ["skills-stats"] as const,
  stats: (id: Id) => ["skill-stats", id] as const,
  versions: (id: Id) => ["skill-versions", id] as const,
};

/** Who owns an eval suite: an agent or a skill. An agent and a skill never share a cache entry. */
export interface EvalOwner {
  kind: "agent" | "skill";
  id: string;
}

export const evalKeys = {
  /** Prefix of every eval cache (cases, runs, run details, drafts, overview, dashboards). */
  all: ["eval"] as const,
  /** An owner's cases with their last result (Evals tabs). */
  cases: (owner: EvalOwner) => ["eval", "cases", owner.kind, owner.id] as const,
  /** An owner's run history (Evals tabs; polled while a run is active). */
  runs: (owner: EvalOwner) => ["eval", "runs", owner.kind, owner.id] as const,
  /** One run with its case results. */
  run: (runId: Id) => ["eval", "run", runId] as const,
  /** Draft case built from a finding (case modal). */
  draft: (findingId: Id) => ["eval", "draft", findingId] as const,
  /** /eval overview: one card per agent plus the recent runs. */
  overview: ["eval", "overview"] as const,
  /** One agent dashboard for one range in days. */
  dashboard: (agentId: Id, days: number) => ["eval", "dashboard", agentId, days] as const,
  /** Prefix: every range of one agent dashboard. */
  dashboardAll: (agentId: Id) => ["eval", "dashboard", agentId] as const,
};

export const ciKeys = {
  /** Prefix of every CI runs list (the /ci-runs page and each agent's CI tab). */
  runsAll: ["ci", "runs"] as const,
  /** CI runs of one agent, or of all agents when `agentId` is omitted. */
  runs: (agentId?: Id) => ["ci", "runs", agentId ?? "all"] as const,
  /** Where one agent is installed in CI (agent CI tab). */
  installations: (agentId: Id) => ["ci", "installations", agentId] as const,
};

export const conventionKeys = {
  /** Saved convention candidates of one repo (Conventions page). */
  list: (repoId: Id) => ["conventions", repoId] as const,
};

export const projectContextKeys = {
  /** Prefix of every repo's doc lists ("used by" counts live on the list). */
  docsAll: ["project-docs"] as const,
  /** Doc list of one repo, optionally server-filtered by `q` (picker + Project Context page). */
  docs: (repoId: Id, q: string) => ["project-docs", repoId, q] as const,
  preview: (repoId: Id, path: Id) => ["project-doc-preview", repoId, path] as const,
  /** Doc-index status of one repo (Project Context page). */
  index: (repoId: Id) => ["doc-index", repoId] as const,
  /** Ordered docs attached to an agent / skill for one repo. */
  agent: (agentId: Id, repoId: Id) => ["agent-context", agentId, repoId] as const,
  skill: (skillId: Id, repoId: Id) => ["skill-context", skillId, repoId] as const,
};
