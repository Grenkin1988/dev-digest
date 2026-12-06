/**
 * Caps and allowlists shared by the modules that read a PR's text for an LLM
 * input (intent, brief). Domain ring: no I/O, no env.
 */

export const TITLE_MAX_CHARS = 300;
export const BODY_MAX_CHARS = 10_000;
export const ISSUE_BODY_MAX_CHARS = 10_000;
export const MAX_ISSUES = 3;
export const MAX_DOCS = 3;
/** External / unusable references recorded as missing context (never fetched). */
export const MAX_RECORDED_REFS = 10;
export const MAX_FILES = 150;
export const MAX_HUNKS_PER_FILE = 5;
export const HUNKS_BLOCK_MAX_CHARS = 6_000;

/** Per-source wall-clock budget for GitHub / git reads. */
export const SOURCE_TIMEOUT_MS = 10_000;

/** Only repo-relative markdown under docs/ or specs/ is ever read from the clone. */
export const DOC_PATH_PATTERN = /^([\w.-]+\/)?(docs|specs)\/[\w./-]+\.md$/;

/** Max chars of an error message that may reach the log (provider errors can quote model output). */
export const ERROR_SUMMARY_MAX = 120;
