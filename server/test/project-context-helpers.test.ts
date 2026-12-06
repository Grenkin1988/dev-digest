import { describe, it, expect } from 'vitest';
import {
  chunkMarkdown,
  decodeUtf8,
  docTypeOf,
  isProjectDocPath,
  isSafeDocPath,
  isSafeRefName,
  listView,
  makeDocMatcher,
  offendingPaths,
  packProjectContext,
  resolveEffectiveDocs,
  selectDocs,
  validateSave,
  type DocRead,
  type DocTreeEntry,
} from '../src/modules/project-context/helpers.js';
import { DEFAULT_PROJECT_CONTEXT_GLOB } from '../src/platform/config.js';
import { estimateTokens } from '../src/modules/_shared/helpers.js';

const matcher = makeDocMatcher(DEFAULT_PROJECT_CONTEXT_GLOB);
const entry = (path: string, over: Partial<DocTreeEntry> = {}): DocTreeEntry => ({
  path,
  mode: '100644',
  size: 10,
  oid: 'a'.repeat(40),
  ...over,
});

describe('doc path rules (AC-1, AC-2, AC-3, AC-5, AC-64, AC-65)', () => {
  it('accepts markdown under specs/ or docs/ at any depth, and types by nearest ancestor', () => {
    for (const p of ['specs/a.md', 'docs/arch/b.md', 'client/docs/c.md', 'docs/specs/d.md']) {
      expect(isProjectDocPath(p, matcher), p).toBe(true);
    }
    expect(docTypeOf('specs/a.md')).toBe('specs');
    expect(docTypeOf('docs/specs/d.md')).toBe('specs');
    expect(docTypeOf('specs/docs/e.md')).toBe('docs');
  });

  it.each([
    'README.md', // no specs/docs ancestor (AC-65)
    'src/notes.md',
    'docs/readme.txt',
    'docs/.hidden/a.md',
    'docs/.a.md',
    'node_modules/x/docs/a.md',
    'docs/node_modules/a.md',
    '.git/docs/a.md',
    'docs/../secret.md',
    '/docs/a.md',
    'docs//a.md',
    'docs/a"b.md',
    'docs/a<b>.md',
    'docs/a\\b.md',
    'docs/a\nb.md',
    'docs/.md',
    '',
  ])('rejects %j', (p) => {
    expect(isProjectDocPath(p, matcher)).toBe(false);
  });

  it('isSafeDocPath alone does not need the folder rule', () => {
    expect(isSafeDocPath('notes/a.md')).toBe(true);
    expect(isSafeDocPath('notes/a.txt')).toBe(false);
  });

  it('selectDocs drops symlinks and non-regular modes, flags too-large and sorts by path (AC-2, AC-4, AC-6)', () => {
    const docs = selectDocs(
      [
        entry('docs/z.md'),
        entry('docs/link.md', { mode: '120000' }),
        entry('docs/sub.md', { mode: '160000' }),
        entry('specs/a.md', { mode: '100755' }),
        entry('docs/big.md', { size: 101 }),
        entry('src/x.ts'),
      ],
      matcher,
      100,
    );
    expect(docs.map((d) => d.path)).toEqual(['docs/big.md', 'docs/z.md', 'specs/a.md']);
    expect(docs.find((d) => d.path === 'docs/big.md')).toMatchObject({ tooLarge: true, type: 'docs' });
    expect(docs.find((d) => d.path === 'docs/z.md')?.tooLarge).toBe(false);
  });

  it('a size equal to the cap is allowed, one byte over is too large (AC-66)', () => {
    const docs = selectDocs([entry('docs/a.md', { size: 102_400 }), entry('docs/b.md', { size: 102_401 })], matcher, 102_400);
    expect(docs.map((d) => d.tooLarge)).toEqual([false, true]);
  });

  it('a custom glob narrows the roots', () => {
    const only = makeDocMatcher('**/specs/**/*.md');
    expect(isProjectDocPath('docs/a.md', only)).toBe(false);
    expect(isProjectDocPath('specs/a.md', only)).toBe(true);
  });
});

describe('ref names and decoding', () => {
  it.each(['origin/main', 'origin/feat/x-1', 'main'])('safe ref %s', (r) => expect(isSafeRefName(r)).toBe(true));
  it.each(['--output=x', '-x', 'a..b', 'a b', 'a;b', 'a\nb', '', 'x/', 'x.lock'])('unsafe ref %j', (r) =>
    expect(isSafeRefName(r)).toBe(false),
  );

  it('decodeUtf8 returns null for invalid bytes (AC-32)', () => {
    expect(decodeUtf8(Buffer.from('héllo', 'utf8'))).toBe('héllo');
    expect(decodeUtf8(Buffer.from([0xff, 0xfe, 0x41]))).toBeNull();
  });
});

describe('listView (AC-4, AC-62)', () => {
  const docs = Array.from({ length: 7 }, (_, i) => ({ path: `docs/f${i}.md` }));

  it('caps and reports truncation with the pre-cap total', () => {
    expect(listView(docs, { cap: 5 })).toMatchObject({ truncated: true, total: 7 });
    expect(listView(docs, { cap: 5 }).items).toHaveLength(5);
    expect(listView(docs, { cap: 7 }).truncated).toBe(false);
  });

  it('filters by case-insensitive substring before capping', () => {
    const v = listView([...docs, { path: 'specs/API.md' }], { q: ' api ', cap: 5 });
    expect(v.items).toEqual([{ path: 'specs/API.md' }]);
    expect(v.total).toBe(1);
  });
});

describe('validateSave (AC-13)', () => {
  it('reports invalid, duplicate and too-large paths once each', () => {
    const byPath = new Map([
      ['docs/a.md', { size: 5 }],
      ['docs/big.md', { size: 500 }],
    ]);
    const v = validateSave(['docs/a.md', 'docs/a.md', 'docs/a.md', 'docs/nope.md', 'docs/big.md'], byPath, 100);
    expect(v).toEqual({ invalid: ['docs/nope.md'], duplicate: ['docs/a.md'], tooLarge: ['docs/big.md'] });
    expect(offendingPaths(v)).toEqual(['docs/nope.md', 'docs/a.md', 'docs/big.md']);
    expect(offendingPaths(validateSave(['docs/a.md'], byPath, 100))).toEqual([]);
  });
});

describe('resolveEffectiveDocs (AC-28)', () => {
  it('agent paths first, then skills in link order; first occurrence wins and keeps its origin', () => {
    const out = resolveEffectiveDocs(
      ['docs/a.md', 'docs/b.md'],
      [
        { name: 'S1', paths: ['docs/b.md', 'docs/c.md'] },
        { name: 'S2', paths: ['docs/c.md', 'docs/d.md'] },
      ],
    );
    expect(out).toEqual([
      { path: 'docs/a.md', origin: { kind: 'agent' } },
      { path: 'docs/b.md', origin: { kind: 'agent' } },
      { path: 'docs/c.md', origin: { kind: 'skill', skill_name: 'S1' } },
      { path: 'docs/d.md', origin: { kind: 'skill', skill_name: 'S2' } },
    ]);
  });
});

describe('packProjectContext (AC-32, AC-33, AC-35, AC-54)', () => {
  const agent = { kind: 'agent' as const };
  const ok = (path: string, tokens: number): DocRead => ({
    path,
    origin: agent,
    outcome: { kind: 'ok', content: `body of ${path}`, tokens },
  });

  it('injects in order, flags changed_in_pr, and logs injected and skipped docs', () => {
    const reads: DocRead[] = [
      ok('docs/a.md', 10),
      { path: 'docs/gone.md', origin: agent, outcome: { kind: 'missing' } },
      { path: 'docs/big.md', origin: { kind: 'skill', skill_name: 'S' }, outcome: { kind: 'too_large', tokens: 99 } },
      { path: 'docs/bin.md', origin: agent, outcome: { kind: 'not_utf8' } },
    ];
    const p = packProjectContext(reads, 100, new Set(['docs/a.md']));
    expect(p.injected).toEqual([{ path: 'docs/a.md', content: 'body of docs/a.md' }]);
    expect(p.trace.map((t) => [t.path, t.status, t.tokens, t.changed_in_pr])).toEqual([
      ['docs/a.md', 'injected', 10, true],
      ['docs/gone.md', 'missing', 0, false],
      ['docs/big.md', 'too_large', 99, false],
      ['docs/bin.md', 'not_utf8', 0, false],
    ]);
    expect(p.tokens).toBe(10);
    expect(p.logLine).toContain('1 doc(s) (~10 tok)');
    expect(p.logLine).toContain('docs/a.md (changed in PR)');
    expect(p.logLine).toContain('docs/gone.md (missing)');
    expect(p.logLine).toContain('docs/big.md (too_large)');
  });

  it('skips a readable doc that would exceed the budget and every later readable doc, never cutting one', () => {
    const p = packProjectContext(
      [ok('docs/a.md', 60), ok('docs/b.md', 50), ok('docs/c.md', 1), { path: 'docs/x.md', origin: agent, outcome: { kind: 'missing' } }],
      100,
      new Set(),
    );
    expect(p.injected.map((d) => d.path)).toEqual(['docs/a.md']);
    expect(p.trace.map((t) => t.status)).toEqual(['injected', 'over_budget', 'over_budget', 'missing']);
  });

  it('an exact fit is injected; no reads gives an empty log line', () => {
    expect(packProjectContext([ok('docs/a.md', 100)], 100, new Set()).trace[0]?.status).toBe('injected');
    expect(packProjectContext([], 100, new Set())).toMatchObject({ logLine: '', injected: [], trace: [] });
  });
});

describe('chunkMarkdown (AC-57)', () => {
  it('splits at headings and ignores headings inside code fences', () => {
    const text = '# A\none\n\n## B\ntwo\n\n```sh\n# not a heading\n```\n';
    const chunks = chunkMarkdown(text, 800);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toBe('# A\none');
    expect(chunks[1]).toContain('# not a heading');
  });

  it('no chunk exceeds the limit, text is not lost, and an oversized paragraph is hard-split', () => {
    const para = (n: number) => `${'w'.repeat(n)}`;
    const text = `# T\n\n${para(300)}\n\n${para(300)}\n\n${para(5000)}\n`;
    const chunks = chunkMarkdown(text, 100);
    for (const c of chunks) expect(estimateTokens(c)).toBeLessThanOrEqual(100);
    expect(chunks.join('').replace(/\s/g, '').replace(/#T/, '').length).toBe(5600);
  });

  it('empty text gives no chunks', () => {
    expect(chunkMarkdown('  \n\n')).toEqual([]);
  });
});
