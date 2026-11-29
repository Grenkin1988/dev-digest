import type { SmartDiffRole } from '@devdigest/shared';

/** Display order of the role groups (core first, mechanical files last). */
export const SMART_DIFF_ROLE_ORDER = [
  'core',
  'tests',
  'wiring',
  'docs',
  'boilerplate',
] as const satisfies readonly SmartDiffRole[];

export interface RoleRule {
  role: SmartDiffRole;
  patterns: readonly RegExp[];
}

/**
 * Classification rules in EVALUATION order (first match wins): boilerplate →
 * tests → wiring → docs. A path matching none is `core`. This order is
 * deliberately different from the display order above: e.g. a snapshot under
 * `__tests__/` is boilerplate, `e2e/README.md` is a test, and
 * `.claude/skills/x/SKILL.md` is wiring, not docs.
 *
 * All patterns are static literals (no user-built RegExp) matched against a
 * normalized path (`/` separators, no leading `./`).
 */
export const ROLE_RULES: readonly RoleRule[] = [
  {
    role: 'boilerplate',
    patterns: [
      // lockfiles and manifests at any depth
      /(^|\/)(pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|package\.json)$/,
      /(^|\/)[^/]+\.lock$/,
      // build output as any path segment
      /(^|\/)(dist|build)\//,
      // snapshots
      /(^|\/)__snapshots__\//,
      /\.snap$/,
      // generated / minified
      /\.generated\./,
      /\.min\.(js|css)$/,
    ],
  },
  {
    role: 'tests',
    patterns: [
      /\.(test|spec)\.[cm]?[jt]sx?$/,
      /(^|\/)(test|tests|__tests__)\//,
      /(^|\/)e2e\//,
    ],
  },
  {
    role: 'wiring',
    patterns: [
      // barrels
      /(^|\/)index\.(ts|tsx|js|jsx|mjs|cjs)$/,
      // tool configs
      /(^|\/)[^/]+\.config\.[cm]?[jt]s$/,
      /(^|\/)tsconfig[^/]*\.json$/,
      /(^|\/)\.eslintrc[^/]*$/,
      /(^|\/)\.env(\.[^/]+)?$/,
      /(^|\/)docker-compose[^/]*\.ya?ml$/,
      /(^|\/)Dockerfile[^/]*$/,
      // repo-level automation
      /^\.github\//,
      /^\.claude\//,
    ],
  },
  {
    role: 'docs',
    patterns: [
      /\.mdx?$/i,
      /(^|\/)(docs|specs)\//,
      /(^|\/)(README|CHANGELOG|LICENSE)[^/]*$/i,
    ],
  },
];
