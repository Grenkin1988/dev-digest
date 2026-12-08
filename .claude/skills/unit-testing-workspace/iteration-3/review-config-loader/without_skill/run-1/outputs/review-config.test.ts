import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadReviewConfig } from './review-config.js';

describe('loadReviewConfig', () => {
  let repoDir: string;

  const writeConfig = (content: unknown) =>
    writeFile(
      path.join(repoDir, '.devdigest.json'),
      typeof content === 'string' ? content : JSON.stringify(content),
      'utf8',
    );

  beforeEach(async () => {
    repoDir = await mkdtemp(path.join(tmpdir(), 'devdigest-review-config-'));
    // Make sure a value from the developer's shell never leaks into a test.
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', undefined);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(repoDir, { recursive: true, force: true });
  });

  describe('config file', () => {
    it('returns the defaults when .devdigest.json is missing', async () => {
      const config = await loadReviewConfig(repoDir);

      // No file and no env var: every field comes from DEFAULT_CONFIG.
      expect(config).toEqual(DEFAULT_CONFIG);
    });

    it('returns a copy, not the DEFAULT_CONFIG object itself', async () => {
      const config = await loadReviewConfig(repoDir);
      config.ignorePaths.push('mutated/**');
      config.maxFindings = 1;

      // Mutating the result must not leak into the shared defaults.
      expect(DEFAULT_CONFIG).toEqual({
        maxFindings: 20,
        ignorePaths: ['node_modules/**', 'dist/**'],
        severityFloor: 'low',
      });
    });

    it('applies every field set in the file', async () => {
      await writeConfig({ maxFindings: 5, severityFloor: 'high', ignorePaths: ['vendor/**'] });

      const config = await loadReviewConfig(repoDir);

      // File values win for scalars; ignorePaths are appended to the defaults.
      expect(config).toEqual({
        maxFindings: 5,
        severityFloor: 'high',
        ignorePaths: ['node_modules/**', 'dist/**', 'vendor/**'],
      });
    });

    it('keeps defaults for fields the file omits', async () => {
      await writeConfig({ severityFloor: 'medium' });

      const config = await loadReviewConfig(repoDir);

      // Only severityFloor changes; the rest stays default.
      expect(config).toEqual({ ...DEFAULT_CONFIG, severityFloor: 'medium' });
    });

    it('de-duplicates ignorePaths shared with the defaults', async () => {
      await writeConfig({ ignorePaths: ['dist/**', 'build/**', 'build/**'] });

      const config = await loadReviewConfig(repoDir);

      // Defaults come first, then new entries, each at most once.
      expect(config.ignorePaths).toEqual(['node_modules/**', 'dist/**', 'build/**']);
    });

    it('treats an empty object as "use defaults"', async () => {
      await writeConfig({});

      // An empty config is valid and changes nothing.
      expect(await loadReviewConfig(repoDir)).toEqual(DEFAULT_CONFIG);
    });

    it('throws a descriptive error when the file is not valid JSON', async () => {
      await writeConfig('{ "maxFindings": 5,');

      // Malformed JSON is reported with the repo dir, not silently ignored.
      await expect(loadReviewConfig(repoDir)).rejects.toThrow(
        `Invalid .devdigest.json in ${repoDir}:`,
      );
    });

    it('throws when .devdigest.json exists but cannot be read as a file', async () => {
      await mkdir(path.join(repoDir, '.devdigest.json'));

      // Only ENOENT falls back to defaults; other read errors (EISDIR) surface.
      await expect(loadReviewConfig(repoDir)).rejects.toThrow(/Invalid \.devdigest\.json in/);
    });

    it('falls back to defaults when the repo directory itself does not exist', async () => {
      const missing = path.join(repoDir, 'does-not-exist');

      // A missing parent directory is also ENOENT, so it is treated as "no config".
      expect(await loadReviewConfig(missing)).toEqual(DEFAULT_CONFIG);
    });
  });

  describe('DEVDIGEST_MAX_FINDINGS', () => {
    it('overrides the default maxFindings', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '7');

      const config = await loadReviewConfig(repoDir);

      // A positive integer in the env replaces the default 20.
      expect(config.maxFindings).toBe(7);
    });

    it('takes precedence over maxFindings from the file', async () => {
      await writeConfig({ maxFindings: 5, severityFloor: 'high' });
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '42');

      const config = await loadReviewConfig(repoDir);

      // Env beats file for maxFindings, and other file fields are kept.
      expect(config.maxFindings).toBe(42);
      expect(config.severityFloor).toBe('high');
    });

    it.each(['0', '-3', 'abc', '', '   '])(
      'is ignored when the value is %j (not a positive integer)',
      async (value) => {
        await writeConfig({ maxFindings: 5 });
        vi.stubEnv('DEVDIGEST_MAX_FINDINGS', value);

        const config = await loadReviewConfig(repoDir);

        // Invalid env values leave the file value in place.
        expect(config.maxFindings).toBe(5);
      },
    );

    it('uses the leading integer of a value like "12abc" or "3.9" (parseInt semantics)', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '12abc');
      // parseInt stops at the first non-digit, so "12abc" becomes 12.
      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(12);

      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '3.9');
      // Decimals are truncated, not rounded.
      expect((await loadReviewConfig(repoDir)).maxFindings).toBe(3);
    });

    it('does not modify DEFAULT_CONFIG when overriding', async () => {
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '3');

      await loadReviewConfig(repoDir);

      // The override is applied to the merged copy only.
      expect(DEFAULT_CONFIG.maxFindings).toBe(20);
    });
  });
});
