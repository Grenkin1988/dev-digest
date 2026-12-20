# Cross-package specs

Index of feature specs whose behaviour changes span two or more packages (`client`,
`server`, `reviewer-core`, `mcp-server`). A spec that changes one package lives in that
package's `specs/` folder instead. Add a row whenever you add a spec here.

Specs are written by the `spec-creator` agent as `SPEC-NN-<slug>.md`. `NN` is shared across
this folder and `client/`, `server/` and `reviewer-core/specs/`. Status: `draft` →
`approved` (user) → `implemented` (doc-writer, or the main session in single-agent mode).
Each package a spec here touches also gets a pointer row in its own `specs/README.md`.

| Spec | Status | Packages | Read when |
|------|--------|----------|-----------|
| [SPEC-01 Project Context Folder](SPEC-01-project-context-folder.md) | implemented | client, server, reviewer-core | Attaching repo docs (specs/, docs/) to agents or skills, injecting `## Project context` into review runs, the Project Context page and doc index, or `specs_read` in the run trace |
| [SPEC-02 PR Brief](SPEC-02-pr-brief.md) | implemented | client, server, reviewer-core | Generating or showing the PR Brief (summary, Risk areas, Review focus) on the Overview tab, `GET/POST /pulls/:id/brief`, the `risk_brief` model call and its budget, or `?tab=diff&file=&line=` navigation |
| [SPEC-03 Eval Pipeline (L06)](SPEC-03-eval-pipeline.md) | implemented | server, client | Eval cases from accepted/dismissed findings, `POST /agents/:id/eval-runs` and frozen snapshots, mechanical recall/precision/citation scoring, run history and compare in the AgentEditor Evals tab, the eval seed, `verify:l06` |
| [SPEC-04 Eval Dashboard and extras](SPEC-04-eval-dashboard-and-extras.md) | implemented | server, client, evals | Eval Dashboard (`/eval`, sidebar, trends, alerts, Run all agents), Promote, case modal extras and single-case runs, the manual Case Editor, skill-owned evals, `evals/skills/unit-testing` cases (depends on SPEC-03) |
| [SPEC-05 Multi-Agent Review](SPEC-05-multi-agent-review.md) | implemented | client, server | The "Pick agents to run" picker on PR Detail, `agentIds` on `POST /pulls/:id/review`, multi-runs (`multi_agent_runs`, `batch_id` link), pre-run time/cost estimates, parallel agent execution, the Multi-Agent Review page (Configure run, Columns, Tabs + detail, View trace) and "Where agents disagree" grouping |
| [SPEC-06 CI export and runs](SPEC-06-ci-export-and-runs.md) | implemented | client, server, agent-runner | Exporting an agent to GitHub Actions (Export Wizard, `devdigest/ci` PR, generated workflow, runner artifact), pulling CI results into `agent_runs` (`source='ci'`), the CI Runs page or the agent CI tab |
