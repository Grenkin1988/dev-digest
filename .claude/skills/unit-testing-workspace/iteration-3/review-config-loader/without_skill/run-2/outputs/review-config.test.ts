import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadReviewConfig } from './review-config.js';

describe('loadReviewConfig', () => {
  let repoDir: string;

  beforeEach(async () => {
    repoDir = await mkdtemp(path.join(os.tmpdir(), 'devdigest-config-'));
    // Make the env var absent by default regardless of the host environment.
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', undefined as unknown as string);
    delete process.env.DEVDIGEST_MAX_FINDINGS;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(repoDir, { recursive: true, force: true });
  });

  const writeConfig = (content: string) =>
    writeFile(path.join(repoDir, '.devdigest.json'), content, 'utf8');

  it('returns the defaults when .devdigest.json is missing', async () => {
    const cfg = await loadReviewConfig(repoDir);
    expect(cfg).toEqual(DEFAULT_CONFIG);
  });

  it('does not hand out the shared DEFAULT_CONFIG arrays (mutation-safe)', async () => {
    const cfg = await loadReviewConfig(repoDir);
    cfg.ignorePaths.push('mutated/**');
    cfg.maxFindings = 1;
    expect(DEFAULT_CONFIG.ignorePaths).toEqual(['node_modules/**', 'dist/**']);
    expect(DEFAULT_CONFIG.maxFindings).toBe(20);
  });

  it('applies values from .devdigest.json over the defaults', async () => {
    await writeConfig(JSON.stringify({ maxFindings: 5, severityFloor: 'high' }));
    const cfg = await loadReviewConfig(repoDir);
    expect(cfg).toEqual({
      maxFindings: 5,
      ignorePaths: ['node_modules/**', 'dist/**'],
      severityFloor: 'high',
    });
  });

  it('unions ignorePaths with the defaults and de-duplicates them', async () => {
    await writeConfig(JSON.stringify({ ignorePaths: ['dist/**', 'vendor/**'] }));
    const cfg = await loadReviewConfig(repoDir);
    expect(cfg.ignorePaths).toEqual(['node_modules/**', 'dist/**', 'vendor/**']);
  });

  it('keeps defaults for keys the file omits (empty object)', async () => {
    await writeConfig('{}');
    expect(await loadReviewConfig(repoDir)).toEqual(DEFAULT_CONFIG);
  });

  it('treats maxFindings: 0 in the file as an explicit value (?? not ||)', async () => {
    await writeConfig(JSON.stringify({ maxFindings: 0 }));
    expect((await loadReviewConfig(repoDir)).maxFindings).toBe(0);
  });

  it('throws a descriptive error for malformed JSON', async () => {
    await writeConfig('{ not json');
    await expect(loadReviewConfig(repoDir)).rejects.toThrow(
      new RegExp(`^Invalid \\.devdigest\\.json in ${repoDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: `),
    );
  });

  it('throws for an empty config file', async () => {
    await writeConfig('');
    await expect(loadReviewConfig(repoDir)).rejects.toThrow(/Invalid \.devdigest\.json/);
  });

  it('throws for read errors other than ENOENT (e.g. path is a directory)', async () => {
    await mkdir(path.join(repoDir, '.devdigest.json'));
    await expect(loadReviewConfig(repoDir)).rejects.toThrow(/Invalid \.devdigest\.json/);
  });

  it('returns defaults when the repo directory itself does not exist', async () => {
    const cfg = await loadReviewConfig(path.join(repoDir, 'does-not-exist'));
    expect(cfg).toEqual(DEFAULT_CONFIG);
  });

  describe('DEVDIGEST_MAX_FINDINGS override', () => {
    it('overrides the default maxFindings', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '7');
      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(7);
    });

    it('takes precedence over the file value', async () => {
      await writeConfig(JSON.stringify({ maxFindings: 5, severityFloor: 'medium' }));
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '42');
      const cfg = await loadReviewConfig(repoDir);
      expect(cfg.maxFindings).toBe(42);
      expect(cfg.severityFloor).toBe('medium');
    });

    it.each([
      ['zero', '0'],
      ['negative', '-3'],
      ['non-numeric', 'abc'],
      ['empty string', ''],
    ])('ignores a %s value and keeps the file/default value', async (_label, value) => {
      await writeConfig(JSON.stringify({ maxFindings: 9 }));
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', value);
      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(9);
    });

    it('parses leading integer digits (parseInt semantics: "12abc" -> 12, "3.9" -> 3)', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '12abc');
      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(12);
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '3.9');
      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(3);
    });

    it('does not mutate DEFAULT_CONFIG when overriding', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '99');
      await loadReviewConfig(repoDir);
      expect(DEFAULT_CONFIG.maxFindings).toBe(20);
    });
  });
});
