/** Constants of the CI export + CI runs module (SPEC-06). */

export const AGENT_DIR = '.devdigest/agents/';
export const SKILL_DIR = '.devdigest/skills/';
export const MEMORY_PATH = '.devdigest/memory.jsonl';
export const RUNNER_PATH = '.devdigest/runner/index.js';
export const WORKFLOW_PATH = '.github/workflows/devdigest-review.yml';

/** The workflow file name GitHub lists runs for (the last segment of `WORKFLOW_PATH`). */
export const WORKFLOW_FILE = 'devdigest-review.yml';
export const ARTIFACT_NAME = 'devdigest-result';
export const RESULT_FILE = 'devdigest-result.json';

export const CI_BRANCH = 'devdigest/ci';
export const PR_TITLE = 'Add DevDigest CI review';
export const PR_BODY =
  'Adds the DevDigest review agent to this repository: a GitHub Actions workflow, the agent ' +
  'manifest, its skills and the runner. Add `OPENROUTER_API_KEY` to the repository Actions ' +
  'secrets before merging.';
export const COMMIT_MESSAGE = 'Add DevDigest CI review';

/** Runs read per installation on refresh. */
export const RUNS_PER_INSTALLATION = 30;
/** Rows the CI Runs page lists / the agent tab lists. */
export const CI_RUNS_LIMIT = 50;
export const AGENT_CI_RUNS_LIMIT = 20;
/** Largest artifact (and inflated file) the ingest will read. */
export const MAX_ARTIFACT_BYTES = 1_000_000;

export const SLUG_MAX_LENGTH = 60;
export const GITHUB_RUN_URL_PREFIX = 'https://github.com/';

/** Stable machine codes of the named export failures (the client maps them to i18n keys). */
export const CI_ERROR = {
  INVALID_WORKFLOW: 'ci_invalid_workflow',
  UNSUPPORTED_PROVIDER: 'ci_unsupported_provider',
  UNSUPPORTED_TARGET: 'ci_unsupported_target',
  REPO_REQUIRED: 'ci_repo_required',
  RUNNER_MISSING: 'ci_runner_missing',
  REPO_CONFLICT: 'ci_repo_conflict',
  REPO_NOT_ACCESSIBLE: 'ci_repo_not_accessible',
  MISSING_WORKFLOW_SCOPE: 'ci_missing_workflow_scope',
  GITHUB_TOKEN_MISSING: 'ci_github_token_missing',
} as const;

/**
 * GitHub-owned actions only, each pinned to a full commit SHA (the tag is a trailing
 * comment). Never a floating tag: a moved tag must not change what runs in a user's repo.
 */
export const ACTION_PINS = {
  checkout: { sha: '11d5960a326750d5838078e36cf38b85af677262', tag: 'v4' },
  setupNode: { sha: '49933ea5288caeca8642d1e84afbd3f7d6820020', tag: 'v4' },
  uploadArtifact: { sha: 'ea165f8d65b6e75b540449e92b4886f43607fa02', tag: 'v4' },
} as const;
