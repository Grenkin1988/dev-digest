// ESLint (flat config) for devdigest-mcp.
//
// 1. stdout carries the MCP stdio protocol, so console.log/info/debug are
//    errors; diagnostics go to stderr via console.error / console.warn.
// 2. Onion rings, applied by analogy with server/eslint.config.mjs
//    (.claude/skills/onion-architecture/SKILL.md §1–2; plan decision D6).
//    Source dependencies point inward only:
//      domain/  pure: no SDK, no api/app/tools/server/config, no I/O, no process
//      app/     use-cases: no SDK, no tools/server; talks to the API via a port
//      api/     driven adapter (HTTP): no SDK, no app/tools
//      tools/   driving adapter (MCP): never calls api/client directly
//    Only src/index.ts (composition root) wires concrete instances.
import tseslint from 'typescript-eslint';

const SDK = ['@modelcontextprotocol/*'];

/** no-restricted-imports with the given forbidden groups. */
const forbid = (groups) => [
  'error',
  { patterns: groups.map(([group, message]) => ({ group, message })) },
];

export default tseslint.config(
  { ignores: ['node_modules/**', 'dist/**'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-console': ['error', { allow: ['error', 'warn'] }],
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': forbid([
        [SDK, 'domain/ is pure: no MCP SDK (onion §1).'],
        [['**/api/*', '../api/*'], 'domain/ must not depend on the HTTP adapter (onion §1).'],
        [['**/app/*', '../app/*'], 'domain/ must not depend on use-cases (onion §1).'],
        [['**/tools/*', '../tools/*', '**/server.js', '../server.js'], 'domain/ must not depend on the MCP adapter (onion §1).'],
        [['**/config.js', '../config.js'], 'domain/ takes values, not config (onion §5).'],
        [['node:*', 'fs', 'http', 'https', 'net', 'child_process'], 'domain/ does no I/O (onion §1).'],
      ]),
      'no-restricted-globals': ['error', { name: 'process', message: 'domain/ must not read process (onion §5).' }, { name: 'fetch', message: 'domain/ does no I/O (onion §1).' }],
    },
  },
  {
    files: ['src/app/**/*.ts'],
    rules: {
      'no-restricted-imports': forbid([
        [SDK, 'app/ is protocol-agnostic: the MCP SDK lives in tools/ and server.ts.'],
        [['**/tools/*', '../tools/*', '**/server.js', '../server.js'], 'app/ must not depend on the MCP adapter.'],
        [['**/api/*', '../api/*'], 'app/ talks to the API through the ApiPort it defines (app/ports.ts), never the adapter.'],
        [['**/config.js', '../config.js'], 'app/ takes ToolSettings; env is read in config.ts only.'],
      ]),
      'no-restricted-globals': ['error', { name: 'fetch', message: 'Inject the API port; no global fetch in use-cases.' }, { name: 'process', message: 'No process in use-cases.' }],
    },
  },
  {
    files: ['src/api/**/*.ts'],
    rules: {
      'no-restricted-imports': forbid([
        [SDK, 'api/ is the HTTP adapter: no MCP SDK.'],
        [['**/app/*', '../app/*', '**/tools/*', '../tools/*', '**/server.js', '../server.js'], 'api/ must not depend on outer layers.'],
        [['**/config.js', '../config.js'], 'api/ takes baseUrl/fetch via its constructor; env is read in config.ts only.'],
      ]),
    },
  },
  {
    files: ['src/tools/**/*.ts', 'src/server.ts'],
    rules: {
      'no-restricted-imports': forbid([
        [['**/api/*', '../api/*', './api/*'], 'tools/ go through app/use-cases, never the HTTP client.'],
        [['**/config.js', '../config.js', './config.js'], 'tools/ get ToolDeps; env is read in config.ts and wired in index.ts only.'],
      ]),
    },
  },
  {
    // `process` (env, exit, …) only in the composition root (index.ts) and config.ts.
    files: ['src/**/*.ts'],
    ignores: ['src/index.ts', 'src/config.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'process', property: 'env', message: 'Read configuration through loadConfig (src/config.ts) only.' },
      ],
    },
  },
  {
    files: ['src/api/**/*.ts', 'src/tools/**/*.ts', 'src/server.ts', 'src/constants.ts'],
    rules: {
      'no-restricted-globals': ['error', { name: 'process', message: 'Only src/index.ts and src/config.ts may use process.' }],
    },
  },
);
