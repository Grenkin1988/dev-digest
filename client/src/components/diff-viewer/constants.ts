/** Constants for the DiffViewer. */
import type { SmartDiffRole } from "@devdigest/shared";
import type { CounterSeverity } from "@/components/severity-counters";

/** Files with this many or fewer changed lines start expanded. */
export const AUTO_EXPAND_MAX_LINES = 200;

/** Matches a unified-diff hunk header, e.g. `@@ -1,2 +1,3 @@`. */
export const HUNK_HEADER_RE = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * CSS custom property holding the height of whatever sticky chrome sits above the
 * diff (the PR header). Sticky group headers stick right below it; 0 when unset.
 */
export const STICKY_OFFSET_VAR = "--diff-sticky-offset";

/** How long a deep-link target (file card or line) stays highlighted. */
export const TARGET_HIGHLIGHT_MS = 2000;

/** Role-group dot colours (CSS variables from the design tokens). */
export const ROLE_DOT_COLOR = {
  core: "var(--accent)",
  tests: "var(--ok)",
  wiring: "var(--info)",
  docs: "var(--text-secondary)",
  boilerplate: "var(--text-muted)",
} as const satisfies Record<SmartDiffRole, string>;

/** Groups that start collapsed (mechanical / reference material). */
export const DEFAULT_COLLAPSED_ROLES: readonly SmartDiffRole[] = ["docs", "boilerplate"];

/** i18n key (under `prReview.smartDiff`) of the label next to a line's top finding. */
export const SEVERITY_LINE_LABEL_KEY = {
  CRITICAL: "lineBlocker",
  WARNING: "lineWarning",
  SUGGESTION: "lineSuggestion",
} as const satisfies Record<CounterSeverity, string>;
