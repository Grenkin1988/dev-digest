import { describe, it, expect } from 'vitest';
import type { Finding } from '@devdigest/shared';
import { buildResultArtifact } from './artifact.js';

const FINDING: Finding = {
  id: 'f1',
  severity: 'CRITICAL',
  category: 'security',
  title: 'Hardcoded key',
  file: 'src/config.ts',
  start_line: 10,
  end_line: 10,
  rationale: 'literal secret',
  confidence: 0.9,
  kind: 'finding',
};

const BASE = {
  findings: [FINDING],
  costUsd: 0.01,
  durationMs: 1234,
  agent: 'Security Reviewer',
  prNumber: 42,
};

describe('buildResultArtifact (AC-28)', () => {
  it('AC-28: includes verdict, agent_id, repo and head_sha when given', () => {
    const artifact = buildResultArtifact({
      ...BASE,
      verdict: 'request_changes',
      agentId: 'agent-1',
      repo: 'acme/widgets',
      headSha: 'abc123',
    });

    // The four new optional fields are present with the given values.
    expect(artifact.verdict).toBe('request_changes');
    expect(artifact.agent_id).toBe('agent-1');
    expect(artifact.repo).toBe('acme/widgets');
    expect(artifact.head_sha).toBe('abc123');
  });

  it('AC-28: omits all four fields (keys absent) when not given, existing fields unchanged', () => {
    const artifact = buildResultArtifact(BASE);

    // Older-shape artifact: no new keys at all, so ingest of old files stays identical.
    expect(Object.keys(artifact)).not.toContain('verdict');
    expect(Object.keys(artifact)).not.toContain('agent_id');
    expect(Object.keys(artifact)).not.toContain('repo');
    expect(Object.keys(artifact)).not.toContain('head_sha');
    // Existing fields are unchanged.
    expect(artifact.findings_count).toBe(1);
    expect(artifact.critical).toBe(1);
    expect(artifact.cost_usd).toBe(0.01);
    expect(artifact.duration_ms).toBe(1234);
    expect(artifact.agent).toBe('Security Reviewer');
    expect(artifact.pr_number).toBe(42);
  });

  it('AC-28: sets only the fields that are defined', () => {
    const artifact = buildResultArtifact({ ...BASE, verdict: 'approve', repo: 'acme/widgets' });

    // Partial input yields partial output.
    expect(artifact.verdict).toBe('approve');
    expect(artifact.repo).toBe('acme/widgets');
    expect(Object.keys(artifact)).not.toContain('agent_id');
    expect(Object.keys(artifact)).not.toContain('head_sha');
  });
});
