import type { PrBriefRecord, PrIntentRecord, SmartDiff } from '@devdigest/shared';
import { MockGitHubClient, MockLLMProvider } from '../../src/adapters/mocks.js';
import type { BriefDeps, BriefPullRef } from '../../src/modules/brief/deps.js';
import type { BriefBlastFacts } from '../../src/modules/brief/helpers.js';
import type { BriefRepository } from '../../src/modules/brief/repository.js';
import { BriefService } from '../../src/modules/brief/service.js';
import { HEAD, PR_ID, WS, makeDetail } from './intent-harness.js';

export { HEAD, PR_ID, WS, makeDetail };

/** In-memory stand-in for BriefRepository (SQL is covered by brief.it.test.ts). */
export class InMemoryBriefRepo {
  rows = new Map<string, PrBriefRecord>();
  upserts = 0;
  async getForPull(prId: string): Promise<PrBriefRecord | undefined> {
    return this.rows.get(prId);
  }
  async upsert(prId: string, record: PrBriefRecord): Promise<void> {
    this.upserts += 1;
    this.rows.set(prId, record);
  }
}

/** A brief model answer that is valid against the default `makeDetail()` PR. */
export const BRIEF_OUTPUT = {
  summary: 'Adds rate limiting to the comments endpoint.',
  risks: [
    {
      kind: 'behaviour change',
      title: 'Limiter rejects bursts',
      explanation: 'Clients that burst now get 429.',
      severity: 'high' as const,
      refs: [{ file: 'src/comments.ts', line_start: 1, line_end: 3 }],
    },
  ],
  review_focus: [{ file: 'src/comments.ts', line: 3, reason: 'new limiter' }],
};

export const EMPTY_BLAST: BriefBlastFacts = {
  degraded: false,
  reason: null,
  summary: '',
  changed_symbols: [],
  downstream: [],
};

export const EMPTY_SMART_DIFF: SmartDiff = {
  groups: [],
  split_suggestion: { too_big: false, total_lines: 3, proposed_splits: [] },
};

export function makeIntentRecord(over: Partial<PrIntentRecord> = {}): PrIntentRecord {
  return {
    pr_id: PR_ID,
    intent: 'Rate limit the comments endpoint.',
    in_scope: ['limiter'],
    out_of_scope: ['auth'],
    mode: 'author_description',
    confidence: 'high',
    sources: [],
    missing_context: [],
    provider: 'openrouter',
    model: 'm',
    head_sha: HEAD,
    derived_at: '2026-11-27T00:00:00.000Z',
    cost_usd: null,
    ...over,
  };
}

export interface BriefHarnessOptions {
  detail?: ReturnType<typeof makeDetail>;
  output?: unknown;
  llm?: MockLLMProvider;
  github?: MockGitHubClient;
  githubError?: Error;
  intent?: PrIntentRecord;
  blast?: BriefBlastFacts | Error;
  smartDiff?: SmartDiff | Error;
  docs?: { path: string; content: string }[] | Error;
  model?: { provider: 'openrouter' | 'openai' | 'anthropic'; model: string } | Error;
  llmError?: Error;
  repo?: InMemoryBriefRepo;
  /** Override the PR / workspace the fake lookup answers for (defaults match the intent harness). */
  prId?: string;
  workspaceId?: string;
  /** Holds the model call open until resolved. */
  gate?: Promise<void>;
}

export function makeBriefHarness(o: BriefHarnessOptions = {}) {
  const llm = o.llm ?? new MockLLMProvider('openai', { structured: o.output ?? BRIEF_OUTPUT });
  const repo = o.repo ?? new InMemoryBriefRepo();
  const state = { headSha: HEAD, detail: o.detail ?? makeDetail() };
  const logs: { level: 'info' | 'warn'; obj: unknown; msg?: string }[] = [];
  const calls = { pullDetail: 0, github: 0, blast: 0, smartDiff: 0, docs: 0, storedIntent: 0 };
  const gated = o.gate
    ? (Object.assign(Object.create(llm), {
        completeStructured: async (req: never) => {
          await o.gate;
          return llm.completeStructured(req);
        },
      }) as MockLLMProvider)
    : llm;
  const github = o.github ?? new MockGitHubClient();

  const deps: BriefDeps = {
    repo: repo as unknown as BriefRepository,
    getPullRef: async (ws, id): Promise<BriefPullRef | undefined> =>
      ws === (o.workspaceId ?? WS) && id === (o.prId ?? PR_ID)
        ? { id: o.prId ?? PR_ID, number: 482, headSha: state.headSha, repo: { id: 'r1', owner: 'acme', name: 'widgets' } }
        : undefined,
    pullDetail: async () => {
      calls.pullDetail++;
      return state.detail;
    },
    storedIntent: async () => {
      calls.storedIntent++;
      return o.intent;
    },
    blast: async () => {
      calls.blast++;
      if (o.blast instanceof Error) throw o.blast;
      return o.blast ?? EMPTY_BLAST;
    },
    smartDiff: async () => {
      calls.smartDiff++;
      if (o.smartDiff instanceof Error) throw o.smartDiff;
      return o.smartDiff ?? EMPTY_SMART_DIFF;
    },
    docs: async () => {
      calls.docs++;
      if (o.docs instanceof Error) throw o.docs;
      return o.docs ?? [];
    },
    github: async () => {
      calls.github++;
      if (o.githubError) throw o.githubError;
      return github;
    },
    model: async () => {
      if (o.model instanceof Error) throw o.model;
      return o.model ?? { provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' };
    },
    llm: async () => {
      if (o.llmError) throw o.llmError;
      return gated;
    },
    now: () => 1_700_000_000_000,
    log: {
      info: (obj, msg) => logs.push({ level: 'info', obj, msg }),
      warn: (obj, msg) => logs.push({ level: 'warn', obj, msg }),
    },
  };
  return { service: new BriefService(deps), llm, repo, logs, calls, state, deps, github };
}

export const structuredCalls = (llm: MockLLMProvider) =>
  llm.calls.filter((c) => c.method === 'completeStructured');

/** The system and user messages of the (only) brief request. */
export function briefPrompt(llm: MockLLMProvider): { system: string; user: string } {
  const call = structuredCalls(llm)[0];
  if (!call) throw new Error('model was not called');
  const messages = (call.req as { messages: { content: string }[] }).messages;
  return { system: messages[0]!.content, user: messages[1]!.content };
}
