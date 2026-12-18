# server — docs

Index of design and reference docs for this module. Add a row whenever you add a
doc here. The module's main README is [`../README.md`](../README.md).

| Doc | Read when |
|-----|-----------|
| [`architecture.md`](architecture.md) | Before changing how pieces fit together — folder map, main data flow, extension points, invariants |
| [`pr-brief.md`](pr-brief.md) | Before changing `GET/POST /pulls/:id/brief`, brief generation (inputs, budget, grounding, failure handling), or the `_shared` helpers it shares with intent |
| [`eval-pipeline.md`](eval-pipeline.md) | Before changing eval cases, runs or scoring (`/agents/:id/eval-*`, `/eval-cases`, `/eval-runs`), the metric and matching rules, the dashboard, Run all, Promote, single-case and skill-owned runs (`/eval/overview`, `/eval/run-all`, `/agents/:id/eval-dashboard`, `/skills/:id/eval-*`), the 30-minute interrupt, the eval seed, or when you need the AC-40 real-model results |
| [`adr/`](adr/README.md) | Before changing a recorded decision (e.g. Intent Layer scope filtering or fetch rules) — why it was made and its consequences |
