import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadReviewConfig } from './review-config.js';

const ENV_KEY = 'DEVDIGEST_MAX_FINDINGS';

describe('loadReviewConfig', () => {
  let repoDir: string;
  let savedEnv: string | undefined;

  beforeEach(async () => {
    // Fresh, isolated repo dir per test; the loader reads the real filesystem.
    repoDir = await mkdtemp(path.join(tmpdir(), 'devdigest-review-config-'));
    // Start every test with the override unset, whatever the host shell has.
    savedEnv = process.env[ENV_KEY];
    delete process.env[ENV_KEY];
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    if (savedEnv === undefined) delete process.env[ENV_KEY];
    else process.env[ENV_KEY] = savedEnv;
    await rm(repoDir, { recursive: true, force: true });
  });

  const writeConfig = (content: string) =>
    writeFile(path.join(repoDir, '.devdigest.json'), content, 'utf8');

  it('returns the defaults when the repo has no .devdigest.json', async () => {
    const config = await loadReviewConfig(repoDir);

    // A missing config file is not an error: the built-in defaults apply unchanged.
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it('merges the file over the defaults and unions ignorePaths without duplicates', async () => {
    await writeConfig(
      JSON.stringify({ maxFindings: 5, severityFloor: 'high', ignorePaths: ['dist/**', 'vendor/**'] }),
    );

    const config = await loadReviewConfig(repoDir);

    // File values win for scalars; ignorePaths keeps the defaults and adds new entries once each.
    expect(config).toEqual({
      maxFindings: 5,
      severityFloor: 'high',
      ignorePaths: ['node_modules/**', 'dist/**', 'vendor/**'],
    });
    // Loading must not mutate the shared defaults object.
    expect(DEFAULT_CONFIG.maxFindings).toBe(20);
    expect(DEFAULT_CONFIG.ignorePaths).toEqual(['node_modules/**', 'dist/**']);
  });

  it('lets DEVDIGEST_MAX_FINDINGS override maxFindings from the file', async () => {
    await writeConfig(JSON.stringify({ maxFindings: 5 }));
    vi.stubEnv(ENV_KEY, '7');

    const config = await loadReviewConfig(repoDir);

    // A valid positive integer in the env beats the file value.
    expect(config.maxFindings).toBe(7);
  });

  it.each(['0', '-3', 'abc', ''])(
    'ignores an invalid DEVDIGEST_MAX_FINDINGS value (%j)',
    async (value) => {
      await writeConfig(JSON.stringify({ maxFindings: 5 }));
      vi.stubEnv(ENV_KEY, value);

      const config = await loadReviewConfig(repoDir);

      // Non-positive or non-numeric overrides are dropped, so the file value stays.
      expect(config.maxFindings).toBe(5);
    },
  );

  it('rejects a malformed .devdigest.json with an error naming the repo', async () => {
    await writeConfig('{ not json');

    // Broken JSON is a user error worth surfacing, not something to silently default over.
    await expect(loadReviewConfig(repoDir)).rejects.toThrow(
      `Invalid .devdigest.json in ${repoDir}:`,
    );
  });
});
