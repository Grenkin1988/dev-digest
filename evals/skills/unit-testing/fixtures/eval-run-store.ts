import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface StoredRun {
  id: string;
  agentId: string;
  recall: number | null;
  finishedAt: string;
}

/**
 * A tiny file-backed store for eval run summaries: one JSON file per run under `dir`.
 * Used by the CLI export. `open()` creates the directory; `close()` stops accepting
 * writes. A write after close throws.
 */
export class EvalRunStore {
  private closed = false;

  private constructor(private readonly dir: string) {}

  static async open(dir: string): Promise<EvalRunStore> {
    await mkdir(dir, { recursive: true });
    return new EvalRunStore(dir);
  }

  async save(run: StoredRun): Promise<void> {
    if (this.closed) throw new Error('EvalRunStore is closed');
    if (!/^[a-z0-9-]+$/.test(run.id)) throw new Error(`invalid run id "${run.id}"`);
    await writeFile(join(this.dir, `${run.id}.json`), JSON.stringify(run), 'utf8');
  }

  /** Runs of one agent, newest first by finishedAt. */
  async listByAgent(agentId: string): Promise<StoredRun[]> {
    const names = (await readdir(this.dir)).filter((n) => n.endsWith('.json'));
    const runs = await Promise.all(
      names.map(async (n) => JSON.parse(await readFile(join(this.dir, n), 'utf8')) as StoredRun),
    );
    return runs
      .filter((r) => r.agentId === agentId)
      .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
  }

  async remove(id: string): Promise<void> {
    await rm(join(this.dir, `${id}.json`), { force: true });
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}
