import type {
  FeatureModelChoice,
  GitHubClient,
  LLMProvider,
  PrDetail,
  PrIntentRecord,
  Provider,
  SmartDiff,
} from '@devdigest/shared';
import type { BriefRepository } from './repository.js';
import type { BriefBlastFacts } from './helpers.js';

/** The slice of a PR the service needs (structural, no repository import). */
export interface BriefPullRef {
  id: string;
  number: number;
  /** Head SHA as currently persisted. */
  headSha: string;
  repo: { id: string; owner: string; name: string };
}

/** Minimal pino-compatible logger. */
export interface BriefLogger {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
}

/**
 * Everything the BriefService needs, injected by the composition root
 * (`platform/container.ts`). The service never sees the Container, another
 * module's repository, or an SDK.
 */
export interface BriefDeps {
  repo: BriefRepository;
  /** Workspace-scoped PR lookup (Postgres only); undefined when the PR isn't in the workspace. */
  getPullRef: (workspaceId: string, prId: string) => Promise<BriefPullRef | undefined>;
  /** TTL-gated PR detail (title, body, files, head SHA). Used by generate only. */
  pullDetail: (workspaceId: string, prId: string) => Promise<PrDetail>;
  /** The stored intent, if any. Never derives. */
  storedIntent: (prId: string) => Promise<PrIntentRecord | undefined>;
  /** The full blast-radius answer of the PR. */
  blast: (workspaceId: string, prId: string) => Promise<BriefBlastFacts>;
  smartDiff: (workspaceId: string, prId: string) => Promise<SmartDiff>;
  /** Docs attached to enabled agents/skills, read at `baseRef`; rejects when the clone is unreadable. */
  docs: (input: { workspaceId: string; repoId: string; baseRef: string }) => Promise<{ path: string; content: string }[]>;
  /** Resolves the GitHub client; rejects when no token is configured. */
  github: () => Promise<GitHubClient>;
  /** The workspace's provider+model for the `risk_brief` feature. */
  model: (workspaceId: string) => Promise<FeatureModelChoice>;
  llm: (provider: Provider) => Promise<LLMProvider>;
  /** Epoch ms clock (injected so timestamps and durations are testable). */
  now: () => number;
  log: BriefLogger;
}
