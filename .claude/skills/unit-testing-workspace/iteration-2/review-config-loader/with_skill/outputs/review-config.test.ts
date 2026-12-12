import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadReviewConfig } from './review-config.js';

// The loader reads the real filesystem, so each test gets its own fresh temp repo dir
// (the filesystem is the I/O boundary; no in-repo fake covers node:fs).
let repoDir: string;

async function writeConfig(content: string): Promise<void> {
  await writeFile(path.join(repoDir, '.devdigest.json'), content, 'utf8');
}

beforeEach(async () => {
  repoDir = await mkdtemp(path.join(tmpdir(), 'devdigest-review-config-'));
  // Start every test without the override, whatever the outer shell has set.
  vi.stubEnv('DEVDIGEST_MAX_FINDINGS', undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(repoDir, { recursive: true, force: true });
});

describe('loadReviewConfig', () => {
  it('returns the defaults when the repo has no .devdigest.json', async () => {
    const config = await loadReviewConfig(repoDir);

    // A missing config file is not an error: the built-in defaults apply unchanged.
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it('merges the file over the defaults and de-duplicates ignorePaths', async () => {
    await writeConfig(
      JSON.stringify({ maxFindings: 5, ignorePaths: ['dist/**', 'vendor/**'], severityFloor: 'high' }),
    );

    const config = await loadReviewConfig(repoDir);

    // File values win, and ignorePaths keeps the defaults plus new entries without repeating dist/**.
    expect(config).toEqual({
      maxFindings: 5,
      ignorePaths: ['node_modules/**', 'dist/**', 'vendor/**'],
      severityFloor: 'high',
    });
  });

  it('does not mutate DEFAULT_CONFIG when the env override applies', async () => {
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '7');

    await loadReviewConfig(repoDir);

    // The override lands on a merged copy, so the shared defaults stay at 20 for later callers.
    expect(DEFAULT_CONFIG.maxFindings).toBe(20);
  });

  it('lets a valid DEVDIGEST_MAX_FINDINGS override maxFindings from the file', async () => {
    await writeConfig(JSON.stringify({ maxFindings: 5 }));
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '42');

    const config = await loadReviewConfig(repoDir);

    // A positive integer in the env beats the file value; other fields are untouched.
    expect(config.maxFindings).toBe(42);
    expect(config.severityFloor).toBe('low');
  });

  it.each(['0', '-3', 'abc', ''])(
    'ignores a non-positive or non-numeric DEVDIGEST_MAX_FINDINGS (%j)',
    async (value) => {
      await writeConfig(JSON.stringify({ maxFindings: 5 }));
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', value);

      const config = await loadReviewConfig(repoDir);

      // An unusable env value is dropped silently, so the file's maxFindings is kept.
      expect(config.maxFindings).toBe(5);
    },
  );

  it('throws a descriptive error when .devdigest.json is not valid JSON', async () => {
    await writeConfig('{ "maxFindings": ');

    // Malformed config must fail loudly and name the repo, not fall back to defaults.
    await expect(loadReviewConfig(repoDir)).rejects.toThrow(
      `Invalid .devdigest.json in ${repoDir}:`,
    );
  });

  it('throws when .devdigest.json exists but cannot be read as a file', async () => {
    await mkdir(path.join(repoDir, '.devdigest.json'));

    // Only a missing file (ENOENT) is tolerated; any other read error surfaces as invalid config.
    await expect(loadReviewConfig(repoDir)).rejects.toThrow(
      `Invalid .devdigest.json in ${repoDir}:`,
    );
  });
});
