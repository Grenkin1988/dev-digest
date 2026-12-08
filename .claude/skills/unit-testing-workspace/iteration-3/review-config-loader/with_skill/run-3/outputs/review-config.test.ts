import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadReviewConfig } from './review-config.js';

// The filesystem is the only I/O boundary here: each test gets its own fresh temp repo dir,
// removed in afterEach. The env var is stubbed per test and restored by vi.unstubAllEnvs().
describe('loadReviewConfig', () => {
  let repoDir: string;

  beforeEach(async () => {
    repoDir = await mkdtemp(path.join(tmpdir(), 'devdigest-config-'));
    // Start every test with the override unset, whatever the host environment holds.
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await rm(repoDir, { recursive: true, force: true });
  });

  const writeConfig = (contents: string) =>
    writeFile(path.join(repoDir, '.devdigest.json'), contents, 'utf8');

  it('returns the defaults when the repo has no .devdigest.json', async () => {
    const config = await loadReviewConfig(repoDir);

    // A missing file is not an error: the loader falls back to the built-in defaults.
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it('does not mutate DEFAULT_CONFIG when the env override applies', async () => {
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '3');

    const config = await loadReviewConfig(repoDir);

    // The override lands on the returned copy only; the shared defaults stay intact for later calls.
    expect(config.maxFindings).toBe(3);
    expect(DEFAULT_CONFIG.maxFindings).toBe(20);
  });

  it('merges values from .devdigest.json over the defaults', async () => {
    await writeConfig(
      JSON.stringify({ maxFindings: 5, ignorePaths: ['vendor/**', 'dist/**'], severityFloor: 'high' }),
    );

    const config = await loadReviewConfig(repoDir);

    // File values win for scalars, and ignorePaths are unioned with the defaults without duplicates.
    expect(config).toEqual({
      maxFindings: 5,
      ignorePaths: ['node_modules/**', 'dist/**', 'vendor/**'],
      severityFloor: 'high',
    });
  });

  it('lets DEVDIGEST_MAX_FINDINGS override maxFindings from the file', async () => {
    await writeConfig(JSON.stringify({ maxFindings: 5, severityFloor: 'medium' }));
    vi.stubEnv('DEVDIGEST_MAX_FINDINGS', '42');

    const config = await loadReviewConfig(repoDir);

    // The env var takes precedence over the file for maxFindings, while other file values still apply.
    expect(config.maxFindings).toBe(42);
    expect(config.severityFloor).toBe('medium');
  });

  it.each([['0'], ['-4'], ['abc'], ['']])(
    'ignores an invalid DEVDIGEST_MAX_FINDINGS value %j',
    async (value) => {
      await writeConfig(JSON.stringify({ maxFindings: 7 }));
      vi.stubEnv('DEVDIGEST_MAX_FINDINGS', value);

      const config = await loadReviewConfig(repoDir);

      // A non-positive or non-numeric override is ignored, so the file value is kept.
      expect(config.maxFindings).toBe(7);
    },
  );

  it('throws a descriptive error when .devdigest.json is not valid JSON', async () => {
    await writeConfig('{ "maxFindings": ');

    // Malformed config is surfaced (not silently defaulted) and names the repo dir it came from.
    await expect(loadReviewConfig(repoDir)).rejects.toThrow(
      `Invalid .devdigest.json in ${repoDir}:`,
    );
  });
});
