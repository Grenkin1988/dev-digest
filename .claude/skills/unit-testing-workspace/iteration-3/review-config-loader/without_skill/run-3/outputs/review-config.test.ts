import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadReviewConfig } from './review-config.js';

let repoDir: string;

async function writeConfig(content: unknown): Promise<void> {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  await writeFile(path.join(repoDir, '.devdigest.json'), text, 'utf8');
}

beforeEach(async () => {
  repoDir = await mkdtemp(path.join(os.tmpdir(), 'devdigest-config-'));
  // Start every test from a known env state, regardless of the outer shell.
  vi.stubEnv('DEVDIGEST_MAX_FINDINGS', undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(repoDir, { recursive: true, force: true });
});

describe('loadReviewConfig', () => {
  describe('without .devdigest.json', () => {
    it('returns the defaults when the file is missing', async () => {
      const config = await loadReviewConfig(repoDir);

      expect(config).toEqual(DEFAULT_CONFIG);
    });

    it('returns a copy, not the shared DEFAULT_CONFIG object', async () => {
      const config = await loadReviewConfig(repoDir);

      expect(config).not.toBe(DEFAULT_CONFIG);
      expect(config.ignorePaths).not.toBe(DEFAULT_CONFIG.ignorePaths);
    });

    it('returns defaults when the repo directory itself does not exist', async () => {
      const config = await loadReviewConfig(path.join(repoDir, 'missing'));

      expect(config).toEqual(DEFAULT_CONFIG);
    });
  });

  describe('with .devdigest.json', () => {
    it('applies values from the file over the defaults', async () => {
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

    it('treats an empty object as all defaults', async () => {
      await writeConfig({});

      expect(await loadReviewConfig(repoDir)).toEqual(DEFAULT_CONFIG);
    });

    it('appends ignorePaths to the defaults and de-duplicates them', async () => {
      await writeConfig({ ignorePaths: ['dist/**', 'coverage/**'] });

      const config = await loadReviewConfig(repoDir);

      expect(config.ignorePaths).toEqual(['node_modules/**', 'dist/**', 'coverage/**']);
    });

    it('keeps maxFindings 0 from the file (nullish, not falsy, fallback)', async () => {
      await writeConfig({ maxFindings: 0 });

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(0);
    });

    it('does not mutate DEFAULT_CONFIG', async () => {
      const snapshot = structuredClone(DEFAULT_CONFIG);
      await writeConfig({ maxFindings: 3, ignorePaths: ['tmp/**'], severityFloor: 'high' });

      await loadReviewConfig(repoDir);

      expect(DEFAULT_CONFIG).toEqual(snapshot);
    });

    it('throws a descriptive error for malformed JSON', async () => {
      await writeConfig('{ "maxFindings": ');

      await expect(loadReviewConfig(repoDir)).rejects.toThrow(
        `Invalid .devdigest.json in ${repoDir}:`,
      );
    });

    it('throws (does not fall back to defaults) for read errors other than ENOENT', async () => {
      // A directory named .devdigest.json makes readFile fail with EISDIR.
      await mkdir(path.join(repoDir, '.devdigest.json'));

      await expect(loadReviewConfig(repoDir)).rejects.toThrow(/Invalid \.devdigest\.json/);
    });
  });

  describe('DEVDIGEST_MAX_FINDINGS override', () => {
    it('overrides the default maxFindings', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '7');

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(7);
    });

    it('takes precedence over the value in .devdigest.json', async () => {
      await writeConfig({ maxFindings: 5, severityFloor: 'high' });
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '50');

      const config = await loadReviewConfig(repoDir);

      expect(config.maxFindings).toBe(50);
      // Other file values are unaffected by the env override.
      expect(config.severityFloor).toBe('high');
    });

    it.each([
      ['zero', '0'],
      ['negative', '-3'],
      ['non-numeric', 'abc'],
      ['empty string', ''],
    ])('ignores a %s value and keeps the file value', async (_label, value) => {
      await writeConfig({ maxFindings: 5 });
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', value);

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(5);
    });

    it('ignores an invalid value and keeps the default when there is no file', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', 'lots');

      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(DEFAULT_CONFIG.maxFindings);
    });

    it('parses the leading integer of values like "12abc" and "8.9" (parseInt semantics)', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '12abc');
      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(12);

      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '8.9');
      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(8);
    });

    it('does not mask a malformed file', async () => {
      await writeConfig('not json');
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '10');

      await expect(loadReviewConfig(repoDir)).rejects.toThrow(/Invalid \.devdigest\.json/);
    });
  });
});
