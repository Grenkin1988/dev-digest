# Workflow retro ledger

One row per `/workflow-retro` run, so multi-agent runs can be compared over time.
Token figures are sub-agent totals (input+output combined) unless the row says `deep`.

| date | label | agents | in→out tok | cache hit | wall | parallelism | cost | top recommendation |
|------|-------|--------|-----------|-----------|------|-------------|------|--------------------|
| 2026-12-05 | sdd-run-spec01-project-context | 7 (all depth-1; L1/L3/test-writer/arch resumed 2–4×) | ~1.10M combined (in/out split n/a) | n/a | ~58 min agent-time (wall n/a, 3 user gates) | ~1.1x (only L1‖L2, arch‖test-writer) | n/a | Planner/auditor must check each step owner against that agent's hard rules (pnpm add, e2e/**, docs/agent-prompts/** all bounced back to the user/main session) |
