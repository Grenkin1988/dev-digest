/**
 * Real dependency-cruiser run (no stub) over a tiny temp repo. Pins that edges
 * come back repo-relative POSIX, matching the walker's `files` and symbols.path.
 * Before the fix, on Windows `relative()` produced `a\\b.ts`, so fileSet never
 * matched and every edge was dropped (empty import graph → no decl_file →
 * blast radius always 0 callers).
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DepCruiseGraph } from '../src/adapters/depgraph/index.js';

// Not os.tmpdir(): dependency-cruiser prefixes absolute paths on another drive
// with cwd on Windows (D:\…\server\C:\Users\…), so the temp repo must share the
// cwd's drive — as production clones do (server/clones).
const root = mkdtempSync(join(process.cwd(), 'test', '.depgraph-'));
mkdirSync(join(root, 'src', 'lib'), { recursive: true });
writeFileSync(join(root, 'src', 'lib', 'util.ts'), 'export const util = () => 1;\n');
writeFileSync(join(root, 'src', 'app.ts'), "import { util } from './lib/util';\nexport const app = util();\n");

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('DepCruiseGraph.buildEdges', () => {
  it('returns local import edges as repo-relative POSIX paths', async () => {
    const edges = await new DepCruiseGraph().buildEdges(root, ['src/app.ts', 'src/lib/util.ts']);
    expect(edges).toEqual([{ from: 'src/app.ts', to: 'src/lib/util.ts' }]);
  }, 60_000);
});
