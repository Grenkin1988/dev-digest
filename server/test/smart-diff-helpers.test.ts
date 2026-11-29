import { describe, it, expect } from 'vitest';
import { SmartDiff, type SmartDiffRole } from '@devdigest/shared';
import {
  buildSmartDiff,
  classifyFile,
  latestActiveFindings,
  normalizePath,
} from '../src/modules/smart-diff/helpers.js';
import type { SmartDiffReview } from '../src/modules/smart-diff/types.js';

/** Decision table of the smart-diff classifier (docs/plans/2026-11-28-smart-diff.md, Step 2). */
const TABLE: [string, SmartDiffRole][] = [
  ['pnpm-lock.yaml', 'boilerplate'],
  ['client/package-lock.json', 'boilerplate'],
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['dist/a.js', 'boilerplate'],
  ['client/build/x.js', 'boilerplate'],
  ['__tests__/__snapshots__/x.snap', 'boilerplate'],
  ['a.test.ts.snap', 'boilerplate'],
  ['src/api.generated.ts', 'boilerplate'],
  ['vendor/jq.min.js', 'boilerplate'],
  ['package.json', 'boilerplate'],
  ['client/package.json', 'boilerplate'],
  ['a.test.ts', 'tests'],
  ['a.test.tsx', 'tests'],
  ['a.it.test.ts', 'tests'],
  ['a.spec.ts', 'tests'],
  ['a.test.js', 'tests'],
  ['a.spec.jsx', 'tests'],
  ['a.test.mjs', 'tests'],
  ['server/test/fake-auth.ts', 'tests'],
  ['src/tests/x.ts', 'tests'],
  ['src/__tests__/x.ts', 'tests'],
  ['e2e/README.md', 'tests'],
  ['e2e/specs/05-pr-diff.flow.json', 'tests'],
  ['server/src/modules/index.ts', 'wiring'],
  ['client/src/components/diff-viewer/index.ts', 'wiring'],
  ['index.js', 'wiring'],
  ['vitest.config.ts', 'wiring'],
  ['eslint.config.mjs', 'wiring'],
  ['tsconfig.json', 'wiring'],
  ['tsconfig.build.json', 'wiring'],
  ['.eslintrc.cjs', 'wiring'],
  ['.env.example', 'wiring'],
  ['docker-compose.yml', 'wiring'],
  ['docker-compose.ci.yaml', 'wiring'],
  ['.github/workflows/ci.yml', 'wiring'],
  ['.claude/skills/security/SKILL.md', 'wiring'],
  ['src/config.ts', 'core'],
  ['README.md', 'docs'],
  ['docs/plans/x.md', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['LICENSE', 'docs'],
  ['server/specs/README.md', 'docs'],
  ['specs/x.json', 'docs'],
  ['src\\win\\path.ts', 'core'],
  ['server/src/modules/pulls/service.ts', 'core'],
];

describe('classifyFile', () => {
  it.each(TABLE)('%s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it('normalizePath turns backslashes into slashes and strips a leading ./', () => {
    expect(normalizePath('.\\src\\a.ts')).toBe('src/a.ts');
    expect(normalizePath('./src/a.ts')).toBe('src/a.ts');
  });
});

function review(over: Partial<SmartDiffReview> & Pick<SmartDiffReview, 'id'>): SmartDiffReview {
  return {
    agent_id: 'a1',
    agent_name: 'Agent',
    kind: 'review',
    created_at: '2026-11-20T10:00:00Z',
    findings: [],
    ...over,
  };
}
const fnd = (file: string, start_line: number, dismissed_at: string | null = null) => ({
  file,
  start_line,
  dismissed_at,
});

describe('latestActiveFindings', () => {
  it("keeps only each agent's newest review, skips summaries and dismissed findings", () => {
    const reviews: SmartDiffReview[] = [
      review({ id: 'old', created_at: '2026-11-20T10:00:00Z', findings: [fnd('a.ts', 1)] }),
      review({
        id: 'new',
        created_at: '2026-11-21T10:00:00Z',
        findings: [fnd('a.ts', 2), fnd('a.ts', 3, '2026-11-22T00:00:00Z')],
      }),
      review({ id: 'other', agent_id: 'a2', findings: [fnd('b.ts', 9)] }),
      review({ id: 'sum', agent_id: 'a3', kind: 'summary', findings: [fnd('c.ts', 5)] }),
    ];
    expect(
      latestActiveFindings(reviews)
        .map((f) => `${f.file}:${f.start_line}`)
        .sort(),
    ).toEqual(['a.ts:2', 'b.ts:9']);
  });
});

describe('buildSmartDiff', () => {
  const files = [
    { path: 'package.json', additions: 1, deletions: 1 },
    { path: 'docs/a.md', additions: 2, deletions: 0 },
    { path: 'src/z.ts', additions: 10, deletions: 3 },
    { path: 'src/a.test.ts', additions: 4, deletions: 0 },
    { path: 'src/a.ts', additions: 5, deletions: 5 },
  ];

  it('orders groups core to boilerplate, keeps input order in a group, sums total_lines, finding_lines unique and sorted', () => {
    const out = buildSmartDiff(files, [
      fnd('src/a.ts', 20),
      fnd('src/a.ts', 3),
      fnd('src/a.ts', 20),
      fnd('src/z.ts', 1),
    ]);
    expect(out.groups.map((g) => g.role)).toEqual(['core', 'tests', 'docs', 'boilerplate']);
    const core = out.groups[0]!;
    expect(core.files.map((f) => f.path)).toEqual(['src/z.ts', 'src/a.ts']);
    expect(core.files[1]!.finding_lines).toEqual([3, 20]);
    expect(core.files[0]!.finding_lines).toEqual([1]);
    expect(out.split_suggestion).toEqual({ too_big: false, total_lines: 31, proposed_splits: [] });
    expect(SmartDiff.parse(out)).toEqual(out);
  });

  it('omits empty groups and gives empty finding_lines with no findings', () => {
    const out = buildSmartDiff([{ path: 'src/a.ts', additions: 1, deletions: 0 }], []);
    expect(out.groups).toEqual([
      { role: 'core', files: [{ path: 'src/a.ts', additions: 1, deletions: 0, finding_lines: [] }] },
    ]);
  });
});
