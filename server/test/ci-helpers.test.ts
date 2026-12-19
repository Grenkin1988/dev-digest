import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { AgentManifest, type CiResultArtifact } from '@devdigest/shared';
import {
  artifactToRunRow,
  buildCiFiles,
  buildManifestYaml,
  isGithubRunUrl,
  parseRepo,
  slugify,
  uniqueSlugs,
} from '../src/modules/ci/helpers.js';
import type { CiAgent, CiInstallationRecord } from '../src/modules/ci/ports.js';

const AGENT: CiAgent = {
  id: 'agent-1',
  name: 'Security Reviewer',
  provider: 'openrouter',
  model: 'anthropic/claude-sonnet-4',
  systemPrompt: 'You review code.\nBe strict.',
  strategy: 'map-reduce',
  ciFailOn: 'warning',
  version: 3,
};

const INSTALLATION: CiInstallationRecord = {
  id: 'inst-1',
  workspaceId: 'ws-1',
  agentId: 'agent-1',
  repo: 'acme/widgets',
  targetType: 'gha',
  status: 'pr_open',
  exportedVersion: 3,
  prUrl: 'https://github.com/acme/widgets/pull/9',
  installedAt: new Date('2026-12-01T00:00:00Z'),
};

const NOW = new Date('2026-12-19T12:00:00Z');
const RUN = { id: 777, url: 'https://github.com/acme/widgets/actions/runs/777', startedAt: '2026-12-18T10:00:00Z', prNumber: 12 };
const ARTIFACT: CiResultArtifact = {
  findings_count: 4,
  cost_usd: 0.25,
  duration_ms: 9000,
  agent: 'Security Reviewer',
  verdict: 'request_changes',
  pr_number: 12,
};

describe('slugify', () => {
  it('lowercases, strips diacritics and collapses punctuation to single dashes', () => {
    // Decision b: NFKD, strip marks, lowercase, [^a-z0-9]+ -> "-", trim dashes.
    expect(slugify('  Café   Reviewer!! ', 'agent')).toBe('cafe-reviewer');
  });

  it('falls back when nothing usable is left', () => {
    // A name made only of symbols/non-latin letters still needs a file name.
    expect(slugify('日本語 !!!', 'agent')).toBe('agent');
    expect(slugify('', 'skill')).toBe('skill');
  });

  it('cuts to 60 characters without a trailing dash', () => {
    // 59 letters + "-" + more letters: the cut lands on the dash, which must be trimmed.
    const slug = slugify(`${'a'.repeat(59)} ${'b'.repeat(20)}`, 'agent');
    expect(slug).toBe('a'.repeat(59));
    expect(slugify('x'.repeat(100), 'agent')).toHaveLength(60);
  });
});

describe('uniqueSlugs', () => {
  it('adds -2, -3 on collision in link order', () => {
    // The first keeps the bare slug; later duplicates are numbered from 2.
    expect(uniqueSlugs(['Lint Rules', 'lint rules', 'LINT-RULES', 'Other'], 'skill')).toEqual([
      'lint-rules',
      'lint-rules-2',
      'lint-rules-3',
      'other',
    ]);
  });

  it('does not let a numbered slug collide with a real one', () => {
    // "a-2" already exists as a name, so the duplicate "a" must skip to "a-3".
    expect(uniqueSlugs(['a', 'a-2', 'a'], 'skill')).toEqual(['a', 'a-2', 'a-3']);
  });
});

describe('parseRepo', () => {
  it('accepts owner/name and lowercases it', () => {
    expect(parseRepo('Acme/Widgets.js')).toEqual({ owner: 'acme', name: 'widgets.js', fullName: 'acme/widgets.js' });
  });

  it.each(['', 'acme', 'acme/', '/widgets', 'acme/widgets/extra', '-acme/w', 'ac me/w', 'acme/wid gets', 'a/../b', 'acme/..', 'acme/.', 'https://github.com/a/b'])(
    'rejects %j',
    (input) => {
      // The value goes into GitHub API paths: anything outside the contract regex is refused.
      expect(parseRepo(input)).toBeNull();
    },
  );

  it('rejects an owner longer than 39 characters', () => {
    expect(parseRepo(`${'a'.repeat(40)}/x`)).toBeNull();
    expect(parseRepo(`${'a'.repeat(39)}/x`)).not.toBeNull();
  });
});

describe('buildManifestYaml (AC-14)', () => {
  it('carries model, prompt, strategy, skills in order, ci_fail_on and the studio agent id', () => {
    const doc = parse(buildManifestYaml(AGENT, ['lint', 'sec'])) as Record<string, unknown>;
    expect(doc).toEqual({
      name: 'Security Reviewer',
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-4',
      system_prompt: 'You review code.\nBe strict.',
      skills: ['lint', 'sec'],
      strategy: 'map-reduce',
      ci_fail_on: 'warning',
      agent_id: 'agent-1',
    });
  });

  it('round-trips through the shared AgentManifest contract the runner reads', () => {
    const parsed = AgentManifest.parse(parse(buildManifestYaml(AGENT, [])));
    expect(parsed.agent_id).toBe('agent-1');
    expect(parsed.skills).toEqual([]);
  });
});

describe('buildCiFiles (AC-7)', () => {
  const files = buildCiFiles({
    agent: AGENT,
    skills: [
      { name: 'Lint Rules', body: 'be tidy' },
      { name: 'Lint rules', body: 'second' },
    ],
    runner: 'console.log("runner")',
    workflow: 'name: wf\n',
  });

  it('lists manifest, one file per skill, empty memory, runner and workflow, in that order', () => {
    expect(files.map((f) => f.path)).toEqual([
      '.devdigest/agents/security-reviewer.yaml',
      '.devdigest/skills/lint-rules.md',
      '.devdigest/skills/lint-rules-2.md',
      '.devdigest/memory.jsonl',
      '.devdigest/runner/index.js',
      '.github/workflows/devdigest-review.yml',
    ]);
  });

  it('references the skill slugs from the manifest', () => {
    const manifest = parse(files[0]!.contents) as { skills: string[] };
    expect(manifest.skills).toEqual(['lint-rules', 'lint-rules-2']);
  });

  it('gives each file its contents: skill body, empty memory, runner text, workflow text', () => {
    expect(files[1]!.contents).toBe('be tidy');
    expect(files[3]!.contents).toBe('');
    expect(files[4]!.contents).toBe('console.log("runner")');
    expect(files[5]!.contents).toBe('name: wf\n');
  });

  it('makes only the workflow editable', () => {
    // Everything else is generated from studio state; an edit would be lost or break the runner.
    expect(files.filter((f) => f.editable).map((f) => f.path)).toEqual(['.github/workflows/devdigest-review.yml']);
  });
});

describe('isGithubRunUrl', () => {
  it('accepts only https://github.com/ links', () => {
    expect(isGithubRunUrl('https://github.com/a/b/actions/runs/1')).toBe(true);
    expect(isGithubRunUrl('http://github.com/a/b')).toBe(false);
    expect(isGithubRunUrl('https://github.com.evil.io/a')).toBe(false);
    expect(isGithubRunUrl('javascript:alert(1)')).toBe(false);
    expect(isGithubRunUrl('')).toBe(false);
  });
});

describe('artifactToRunRow (AC-20)', () => {
  it('builds a CI row with a null pr_id, status done and numbers/enums from the artifact', () => {
    const row = artifactToRunRow(ARTIFACT, RUN, INSTALLATION, NOW);
    expect(row).toEqual({
      workspaceId: 'ws-1',
      agentId: 'agent-1',
      repo: 'acme/widgets',
      prNumber: 12,
      githubRunId: 777,
      runUrl: 'https://github.com/acme/widgets/actions/runs/777',
      verdict: 'request_changes',
      findingsCount: 4,
      costUsd: 0.25,
      durationMs: 9000,
      ranAt: new Date('2026-12-18T10:00:00Z'),
      status: 'done',
      source: 'ci',
      prId: null,
    });
  });

  it('takes agent and repo from the installation, never from the artifact', () => {
    // The artifact is untrusted text written by a workflow in the user's repo.
    const row = artifactToRunRow({ ...ARTIFACT, agent_id: 'other-agent', repo: 'evil/repo' }, RUN, INSTALLATION, NOW);
    expect(row.agentId).toBe('agent-1');
    expect(row.repo).toBe('acme/widgets');
  });

  it('keeps cost null instead of 0, and verdict null when absent', () => {
    const row = artifactToRunRow({ ...ARTIFACT, cost_usd: null, verdict: undefined, duration_ms: undefined }, RUN, INSTALLATION, NOW);
    expect(row.costUsd).toBeNull();
    expect(row.verdict).toBeNull();
    expect(row.durationMs).toBeNull();
  });

  it('prefers the artifact PR number, else the run PR number, else null', () => {
    expect(artifactToRunRow({ ...ARTIFACT, pr_number: 5 }, RUN, INSTALLATION, NOW).prNumber).toBe(5);
    expect(artifactToRunRow({ ...ARTIFACT, pr_number: undefined }, RUN, INSTALLATION, NOW).prNumber).toBe(12);
    expect(artifactToRunRow({ ...ARTIFACT, pr_number: null }, { ...RUN, prNumber: null }, INSTALLATION, NOW).prNumber).toBeNull();
  });

  it('stores a run url only when it is a github.com link', () => {
    expect(artifactToRunRow(ARTIFACT, { ...RUN, url: 'https://evil.example/x' }, INSTALLATION, NOW).runUrl).toBeNull();
  });

  it('falls back to now when the run start time is not a date', () => {
    expect(artifactToRunRow(ARTIFACT, { ...RUN, startedAt: 'nonsense' }, INSTALLATION, NOW).ranAt).toEqual(NOW);
  });
});
