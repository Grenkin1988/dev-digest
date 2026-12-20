import { readFile } from 'node:fs/promises';
import type { RunnerBundleSource } from '../../modules/ci/ports.js';

/** Reads the built runner (`agent-runner/dist/index.js`) from disk; `null` when absent. */
export class FsRunnerBundle implements RunnerBundleSource {
  constructor(private readonly path: string) {}

  async read(): Promise<string | null> {
    try {
      return await readFile(this.path, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }
}
