import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadReviewConfig } from './review-config.js';

describe('loadReviewConfig', () => {
  let repoDir: string;

  async function writeConfig(contents: unknown): Promise<void> {
    const text = typeof contents === 'string' ? contents : JSON.stringify(contents);
    await writeFile(path.join(repoDir, '.devdigest.json'), text, 'utf8');
  }

  beforeEach(async () => {
    repoDir = await mkdtemp(path.join(os.tmpdir(), 'devdigest-review-config-'));
    // Make sure a value from the developer's shell never leaks into a test.
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', undefined);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(repoDir, { recursive: true, force: true });
  });

  describe('without .devdigest.json', () => {
    it('returns the defaults when the file does not exist', async () => {
      const config = await loadReviewConfig(repoDir);

      expect(config).toEqual(DEFAULT_CONFIG);
    });

    it('returns a fresh object, not the shared DEFAULT_CONFIG instance', async () => {
      const config = await loadReviewConfig(repoDir);

      expect(config).not.toBe(DEFAULT_CONFIG);
      expect(config.ignorePaths).not.toBe(DEFAULT_CONFIG.ignorePaths);
    });

    it('returns the defaults when the repo directory itself does not exist', async () => {
      const config = await loadReviewConfig(path.join(repoDir, 'missing'));

      expect(config).toEqual(DEFAULT_CONFIG);
    });
  });

  describe('with .devdigest.json', () => {
    it('overrides scalar fields from the file', async () => {
      await writeConfig({ maxFindings: 5, severityFloor: 'high' });

      const config = await loadReviewConfig(repoDir);

      expect(config.maxFindings).toBe(5);
      expect(config.severityFloor).toBe('high');
    });

    it('keeps defaults for fields the file omits', async () => {
      await writeConfig({ severityFloor: 'medium' });

      const config = await loadReviewConfig(repoDir);

      expect(config).toEqual({ ...DEFAULT_CONFIG, severityFloor: 'medium' });
    });

    it('treats an empty object as "use defaults"', async () => {
      await writeConfig({});

      expect(await loadReviewConfig(repoDir)).toEqual(DEFAULT_CONFIG);
    });

    it('appends ignorePaths to the defaults instead of replacing them', async () => {
      await writeConfig({ ignorePaths: ['coverage/**', 'fixtures/**'] });

      const config = await loadReviewConfig(repoDir);

      expect(config.ignorePaths).toEqual([
        'node_modules/**',
        'dist/**',
        'coverage/**',
        'fixtures/**',
      ]);
    });

    it('de-duplicates ignorePaths that repeat a default', async () => {
      await writeConfig({ ignorePaths: ['dist/**', 'build/**', 'build/**'] });

      const config = await loadReviewConfig(repoDir);

      expect(config.ignorePaths).toEqual(['node_modules/**', 'dist/**', 'build/**']);
    });

    it('falls back to the default when a field is explicitly null', async () => {
      await writeConfig({ maxFindings: null, severityFloor: null });

      const config = await loadReviewConfig(repoDir);

      expect(config.maxFindings).toBe(DEFAULT_CONFIG.maxFindings);
      expect(config.severityFloor).toBe(DEFAULT_CONFIG.severityFloor);
    });

    it('keeps maxFindings: 0 from the file (?? only skips null/undefined)', async () => {
      await writeConfig({ maxFindings: 0 });

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(0);
    });

    it('does not mutate DEFAULT_CONFIG', async () => {
      const snapshot = structuredClone(DEFAULT_CONFIG);
      await writeConfig({ maxFindings: 3, ignorePaths: ['x/**'], severityFloor: 'high' });
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '7');

      await loadReviewConfig(repoDir);

      expect(DEFAULT_CONFIG).toEqual(snapshot);
    });
  });

  describe('invalid .devdigest.json', () => {
    it('rejects malformed JSON with a message naming the repo dir', async () => {
      await writeConfig('{ "maxFindings": 5,');

      await expect(loadReviewConfig(repoDir)).rejects.toThrow(
        `Invalid .devdigest.json in ${repoDir}:`,
      );
    });

    it('rejects an empty file', async () => {
      await writeConfig('');

      await expect(loadReviewConfig(repoDir)).rejects.toThrow(/^Invalid \.devdigest\.json in /);
    });

    it('rejects non-ENOENT read errors (e.g. .devdigest.json is a directory)', async () => {
      await mkdir(path.join(repoDir, '.devdigest.json'));

      await expect(loadReviewConfig(repoDir)).rejects.toThrow(
        `Invalid .devdigest.json in ${repoDir}:`,
      );
    });
  });

  describe('DEVDIGEST_MAX_FINDINGS', () => {
    it('overrides the default maxFindings', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '42');

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(42);
    });

    it('takes precedence over maxFindings from the file', async () => {
      await writeConfig({ maxFindings: 5 });
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '9');

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(9);
    });

    it('only affects maxFindings', async () => {
      await writeConfig({ ignorePaths: ['a/**'], severityFloor: 'medium' });
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '9');

      const config = await loadReviewConfig(repoDir);

      expect(config).toEqual({
        maxFindings: 9,
        ignorePaths: ['node_modules/**', 'dist/**', 'a/**'],
        severityFloor: 'medium',
      });
    });

    it('uses the leading integer of a value like "12abc" (parseInt semantics)', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '12abc');

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(12);
    });

    it('truncates a decimal value', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '7.9');

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(7);
    });

    it.each([
      ['empty string', ''],
      ['non-numeric', 'abc'],
      ['zero', '0'],
      ['negative', '-3'],
      ['whitespace only', '   '],
    ])('is ignored when %s (%j), keeping the file value', async (_label, value) => {
      await writeConfig({ maxFindings: 5 });
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', value);

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(5);
    });

    it('is ignored when invalid and no file exists, keeping the default', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', 'lots');

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(DEFAULT_CONFIG.maxFindings);
    });

    it('is not consulted before a malformed file error', async () => {
      await writeConfig('not json');
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '10');

      await expect(loadReviewConfig(repoDir)).rejects.toThrow(/Invalid \.devdigest\.json/);
    });
  });
});
