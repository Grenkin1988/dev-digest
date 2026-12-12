import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadReviewConfig } from './review-config.js';

// The filesystem is the I/O boundary; mocks.ts has no fs fake, so each test gets its own
// throwaway repo dir (the pattern used by the other adapter tests) and removes it afterwards.
let repoDir: string;

beforeEach(async () => {
  repoDir = await mkdtemp(join(tmpdir(), 'dd-review-config-'));
  // Start every test without the override, whatever the host shell has set.
  vi.stubEnv('DEVDIGEST_MAX_FINDINGS', undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(repoDir, { recursive: true, force: true });
});

async function writeRepoConfig(content: string): Promise<void> {
  await writeFile(join(repoDir, '.devdigest.json'), content, 'utf8');
}

describe('loadReviewConfig', () => {
  it('returns the defaults when the repo has no .devdigest.json', async () => {
    const config = await loadReviewConfig(repoDir);

    // A missing config file is normal, not an error: the built-in defaults apply as-is.
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it('merges values from .devdigest.json over the defaults', async () => {
    await writeRepoConfig(
      JSON.stringify({ maxFindings: 5, severityFloor: 'high', ignorePaths: ['dist/**', 'vendor/**'] }),
    );

    const config = await loadReviewConfig(repoDir);

    // File values win for scalars, and ignorePaths are added to the defaults without duplicates.
    expect(config).toEqual({
      maxFindings: 5,
      severityFloor: 'high',
      ignorePaths: ['node_modules/**', 'dist/**', 'vendor/**'],
    });
  });

  it('does not mutate DEFAULT_CONFIG when the env override applies', async () => {
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '3');

    await loadReviewConfig(repoDir);

    // The override lands on a merged copy, so the shared defaults stay intact for later calls.
    expect(DEFAULT_CONFIG.maxFindings).toBe(20);
  });

  it('lets DEVDIGEST_MAX_FINDINGS override maxFindings from the file', async () => {
    await writeRepoConfig(JSON.stringify({ maxFindings: 5 }));
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '42');

    const config = await loadReviewConfig(repoDir);

    // The environment beats the repo file for maxFindings.
    expect(config.maxFindings).toBe(42);
  });

  it.each(['0', '-4', 'abc', ''])(
    'ignores a non-positive or non-numeric DEVDIGEST_MAX_FINDINGS (%j)',
    async (value) => {
      await writeRepoConfig(JSON.stringify({ maxFindings: 7 }));
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', value);

      const config = await loadReviewConfig(repoDir);

      // An unusable override is dropped silently and the file value is kept.
      expect(config.maxFindings).toBe(7);
    },
  );

  it('rejects with a descriptive error when .devdigest.json is not valid JSON', async () => {
    await writeRepoConfig('{ "maxFindings": ');

    // A broken config file must fail loudly, naming the repo, rather than fall back to defaults.
    await expect(loadReviewConfig(repoDir)).rejects.toThrow(
      `Invalid .devdigest.json in ${repoDir}:`,
    );
  });

  it('rejects when .devdigest.json exists but cannot be read as a file', async () => {
    // A directory at the config path gives a read error other than ENOENT.
    await mkdir(join(repoDir, '.devdigest.json'));

    // Only a missing file is tolerated; any other read failure is surfaced as an invalid config.
    await expect(loadReviewConfig(repoDir)).rejects.toThrow(
      `Invalid .devdigest.json in ${repoDir}:`,
    );
  });
});
