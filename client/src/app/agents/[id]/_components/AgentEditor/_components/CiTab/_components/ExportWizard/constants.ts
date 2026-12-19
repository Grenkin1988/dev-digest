import type { CiTarget } from "@devdigest/shared";

/** Export targets in display order; only GitHub Actions is available today. */
export const CI_TARGETS: readonly { key: CiTarget; labelKey: string; descKey: string; available: boolean }[] = [
  { key: "gha", labelKey: "targets.gha", descKey: "targets.ghaDesc", available: true },
  { key: "circle", labelKey: "targets.circle", descKey: "targets.circleDesc", available: false },
  { key: "jenkins", labelKey: "targets.jenkins", descKey: "targets.jenkinsDesc", available: false },
  { key: "cli", labelKey: "targets.cli", descKey: "targets.cliDesc", available: false },
];

export const STEP_KEYS = ["target", "preview", "configure", "install"] as const;
export const LAST_STEP = STEP_KEYS.length - 1;

export const POST_AS_OPTIONS = [
  { value: "github_review", labelKey: "postAs.githubReview" },
  { value: "pr_comment", labelKey: "postAs.prComment" },
  { value: "none", labelKey: "postAs.none" },
] as const;

/** Same pattern as the server's `CiExportInput.repo`. */
export const REPO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;

export const RUNNER_PATH = ".devdigest/runner/index.js";
export const WORKFLOW_PATH = ".github/workflows/devdigest-review.yml";
export const ZIP_FILE_NAME = "devdigest-ci.zip";

/** Stable server error codes that have an `exportWizard.errors.<code>` message. */
export const CI_ERROR_CODES = [
  "ci_invalid_workflow",
  "ci_unsupported_provider",
  "ci_unsupported_target",
  "ci_repo_required",
  "ci_runner_missing",
  "ci_repo_conflict",
  "ci_repo_not_accessible",
  "ci_missing_workflow_scope",
  "ci_github_token_missing",
] as const;
