# server — specs

Index of feature specs for this module. Add a row whenever you add a spec here.

Specs are written by the `spec-creator` agent as `SPEC-NN-<slug>.md`. `NN` is shared across
the root `specs/` and `client/`, `server/`, `reviewer-core/specs/`. A spec that changes more than one package lives in the root [`specs/`](../../specs/README.md) and gets a pointer row here, marked "(cross-package)". Status: `draft` → `approved` (user) →
`implemented` (doc-writer).

| Spec | Status | Read when |
|------|--------|-----------|
| [SPEC-01 Project Context Folder](../../specs/SPEC-01-project-context-folder.md) (cross-package) | implemented | Doc listing/preview/reindex routes, agent/skill doc attachments, run-executor project context, trace `specs_read` |
| [SPEC-02 PR Brief](../../specs/SPEC-02-pr-brief.md) (cross-package) | implemented | `GET/POST /pulls/:id/brief`, the `pr_brief` cache and SHA staleness, the one `risk_brief` model call, its input budget and path/line post-validation |
| [SPEC-03 Eval Pipeline (L06)](../../specs/SPEC-03-eval-pipeline.md) (cross-package) | implemented | Eval case/run routes and storage (migration 0015), run snapshots and dataset versions, the pure scoring rules, the eval contract file shared with the client, the eval seed, `pnpm verify:l06` |
| [SPEC-04 Eval Dashboard and extras](../../specs/SPEC-04-eval-dashboard-and-extras.md) (cross-package) | implemented | Eval dashboard and Run-all routes, Promote, single-case runs, skill-owned eval cases and runs |
| [SPEC-05 Multi-Agent Review](../../specs/SPEC-05-multi-agent-review.md) (cross-package) | implemented | `agentIds` on `POST /pulls/:id/review`, writing/reading `multi_agent_runs` (id = `agent_runs.batch_id`), parallel run-executor, the agent estimate read, location grouping and conflicts on the multi-run read |
| [SPEC-05 CI export and runs](../../specs/SPEC-05-ci-export-and-runs.md) (cross-package) | implemented | `POST /agents/:id/export-ci`, CI installations, CI run ingest (`POST /ci/runs/refresh`, `GET /ci/runs`), `agent_runs` `source='ci'` columns |
