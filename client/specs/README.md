# client — specs

Index of feature specs for this module. Add a row whenever you add a spec here.

Specs are written by the `spec-creator` agent as `SPEC-NN-<slug>.md`. `NN` is shared across
the root `specs/` and `client/`, `server/`, `reviewer-core/specs/`. A spec that changes more than one package lives in the root [`specs/`](../../specs/README.md) and gets a pointer row here, marked "(cross-package)". Status: `draft` → `approved` (user) →
`implemented` (doc-writer).

| Spec | Status | Read when |
|------|--------|-----------|
| [SPEC-01 Project Context Folder](../../specs/SPEC-01-project-context-folder.md) (cross-package) | implemented | Agent/skill Context tabs, the Project Context page, or the trace drawer's Specs read / Project context block |
| [SPEC-02 PR Brief](../../specs/SPEC-02-pr-brief.md) (cross-package) | implemented | The Overview PR Brief block (Generate/Refresh, Risk areas, Review focus, stale and missing-data states) or Files changed `file`/`line` URL navigation |
| [SPEC-03 Eval Pipeline (L06)](../../specs/SPEC-03-eval-pipeline.md) (cross-package) | implemented | FindingCard "Turn into eval case", the eval case modal, the AgentEditor Evals tab, run history and compare |
| [SPEC-04 Eval Dashboard and extras](../../specs/SPEC-04-eval-dashboard-and-extras.md) (cross-package) | implemented | The Eval Dashboard page and its sidebar item, trends and alerts, Promote, case modal extras (Files, Finding skeleton, Run case, Run on save), Case Editor, the Skill editor Evals tab |
| [SPEC-05 Multi-Agent Review](../../specs/SPEC-05-multi-agent-review.md) (cross-package) | implemented | The PR Detail agent picker (replaces RunReviewDropdown), the `/repos/:repoId/multi-agent` page (Configure run, estimates, Columns / Tabs views, View trace drawer, "Where agents disagree" block) |
| [SPEC-06 CI export and runs](../../specs/SPEC-06-ci-export-and-runs.md) (cross-package) | implemented | The agent CI tab, the Export to CI wizard, the CI Runs page |
