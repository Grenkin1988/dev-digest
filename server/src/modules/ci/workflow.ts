import { parse } from 'yaml';
import { ACTION_PINS, ARTIFACT_NAME, RESULT_FILE, RUNNER_PATH } from './constants.js';

export type PostAs = 'github_review' | 'pr_comment' | 'none';
export type Trigger = 'opened' | 'synchronize' | 'reopened';

export interface WorkflowOptions {
  triggers?: readonly Trigger[];
  postAs?: PostAs;
}

const pin = (p: { sha: string; tag: string }): string => `${p.sha} # ${p.tag}`;

/**
 * The GitHub Actions workflow text. Fixed template: the only inputs are the trigger types
 * (`opened` and `synchronize` are always on, `reopened` is opt-in) and `post_as`, which is an
 * enum, so no user text reaches the YAML. Values reach the runner through `env:`, never
 * through `run:` interpolation.
 */
export function generateWorkflow(opts: WorkflowOptions = {}): string {
  const types = ['opened', 'synchronize', ...(opts.triggers?.includes('reopened') ? ['reopened'] : [])];
  const postAs: PostAs = opts.postAs ?? 'github_review';
  return `name: DevDigest review

on:
  pull_request:
    types: [${types.join(', ')}]

permissions:
  contents: read
  pull-requests: write

jobs:
  review:
    # Fork PRs get no secrets: skip them instead of failing.
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${pin(ACTION_PINS.checkout)}
        with:
          persist-credentials: false
      - uses: actions/setup-node@${pin(ACTION_PINS.setupNode)}
        with:
          node-version: 22
      - name: DevDigest review
        run: node ${RUNNER_PATH}
        env:
          OPENROUTER_API_KEY: \${{ secrets.OPENROUTER_API_KEY }}
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          DEVDIGEST_POST_AS: ${postAs}
      - uses: actions/upload-artifact@${pin(ACTION_PINS.uploadArtifact)}
        if: \${{ !cancelled() }}
        with:
          name: ${ARTIFACT_NAME}
          path: ${RESULT_FILE}
          if-no-files-found: ignore
`;
}

/** True when `text` parses as YAML (a hand-edited workflow must, before it is committed). */
export function isValidYaml(text: string): boolean {
  try {
    parse(text);
    return true;
  } catch {
    return false;
  }
}
