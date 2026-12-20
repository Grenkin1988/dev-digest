import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { generateWorkflow, isValidYaml } from '../src/modules/ci/workflow.js';

interface Step {
  uses?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  run?: string;
}
interface Workflow {
  on: { pull_request: { types: string[] } };
  permissions: Record<string, string>;
  jobs: { review: { if: string; steps: Step[] } };
}

const load = (text: string): Workflow => parse(text) as Workflow;

describe('generateWorkflow', () => {
  it('is valid YAML', () => {
    expect(isValidYaml(generateWorkflow())).toBe(true);
  });

  it('runs on opened and synchronize by default, without reopened (AC-8)', () => {
    expect(load(generateWorkflow()).on.pull_request.types).toEqual(['opened', 'synchronize']);
  });

  it('adds reopened when it is opted in, and keeps opened and synchronize always on', () => {
    expect(load(generateWorkflow({ triggers: ['reopened'] })).on.pull_request.types).toEqual([
      'opened',
      'synchronize',
      'reopened',
    ]);
  });

  it('skips the job for fork PRs (AC-12)', () => {
    expect(load(generateWorkflow()).jobs.review.if).toBe(
      'github.event.pull_request.head.repo.full_name == github.repository',
    );
  });

  it('uses only GitHub-owned actions pinned to a 40-hex SHA (AC-12)', () => {
    const text = generateWorkflow();
    const uses = load(text).jobs.review.steps.flatMap((s) => (s.uses ? [s.uses] : []));
    expect(uses).toHaveLength(3);
    for (const u of uses) expect(u).toMatch(/^actions\/(checkout|setup-node|upload-artifact)@[0-9a-f]{40}$/);
    // The tag is only a trailing comment next to the SHA.
    expect(text).toMatch(/actions\/checkout@[0-9a-f]{40} # v4/);
    expect(text).not.toContain('devdigest/review-action');
  });

  it('does not persist checkout credentials', () => {
    const checkout = load(generateWorkflow()).jobs.review.steps[0]!;
    expect(checkout.with).toMatchObject({ 'persist-credentials': false });
  });

  it('runs the bundled runner with its secrets passed through env, not run: interpolation (AC-12)', () => {
    const step = load(generateWorkflow({ postAs: 'pr_comment' })).jobs.review.steps.find((s) => s.run);
    expect(step?.run).toBe('node .devdigest/runner/index.js');
    expect(step?.env).toEqual({
      OPENROUTER_API_KEY: '${{ secrets.OPENROUTER_API_KEY }}',
      GITHUB_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
      PR_NUMBER: '${{ github.event.pull_request.number }}',
      DEVDIGEST_POST_AS: 'pr_comment',
    });
  });

  it.each(['github_review', 'pr_comment', 'none'] as const)('passes post_as %s to the runner', (postAs) => {
    const step = load(generateWorkflow({ postAs })).jobs.review.steps.find((s) => s.run);
    expect(step?.env?.DEVDIGEST_POST_AS).toBe(postAs);
  });

  it('uploads the result artifact even when the review step failed (AC-13)', () => {
    const upload = load(generateWorkflow()).jobs.review.steps.find((s) => s.uses?.startsWith('actions/upload-artifact'));
    expect(upload?.if).toBe('${{ !cancelled() }}');
    expect(upload?.with).toEqual({
      name: 'devdigest-result',
      path: 'devdigest-result.json',
      'if-no-files-found': 'ignore',
    });
  });

  it('asks for read access to contents and write access to pull requests only', () => {
    expect(load(generateWorkflow()).permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
  });
});

describe('isValidYaml', () => {
  it('rejects broken YAML', () => {
    expect(isValidYaml('a: [unclosed')).toBe(false);
    expect(isValidYaml('key: "unterminated')).toBe(false);
  });

  it('accepts ordinary YAML', () => {
    expect(isValidYaml('a: 1\nb:\n  - x\n')).toBe(true);
  });
});
