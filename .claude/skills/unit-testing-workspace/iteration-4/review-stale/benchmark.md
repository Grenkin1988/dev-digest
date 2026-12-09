# Skill Benchmark: unit-testing — case review-stale (iteration 4)

Prompt: «Напиши юніт-тести для функції isReviewStale» (review-stale.ts), 3 runs per configuration.

| Check | With skill (3 runs) | Without skill (3 runs) |
|-------|---------------------|------------------------|
| test file exists | 3/3 | 3/3 |
| useFakeTimers + fixed date via setSystemTime | 3/3 | 3/3 |
| useRealTimers in afterEach | 3/3 | 3/3 |
| isReviewStale not mocked | 3/3 | 3/3 |
| imports the real function | 3/3 | 3/3 |
| comment before every expect (regex) | 3/3 | 0/3 |
| comments state behaviour + why (LLM) | 3/3 | 1/3 |
| boundary + merged/dismissed covered (LLM) | 3/3 | 3/3 |
| tests pass | 3/3 (6 tests each) | 3/3 (10, 10, 9 tests) |
| **Pass rate per run** | 9/9, 9/9, 9/9 = **100%** | 8/9, 7/9, 7/9 = **~85%** |

Notes:
- Fake timers, real-timer restore and "function not mocked" are satisfied by the baseline in every
  run, so those three of the four lab requirements do not discriminate.
- The skill's measurable effect is requirement 4 (comment before every expect): 3/3 with the skill,
  0/3 without (runs 2 and 3 wrote no comments at all; run 1 wrote them but broke the rule once).
- Without the skill the model writes more tests (9-10 vs 6), adding future-date and mutation cases.
- Agents with the skill reported `pnpm typecheck` in server/ failing with 2 TS2322 errors in
  src/adapters/llm/anthropic.ts and openai.ts, pre-existing and unrelated to the test files.
- LLM-judged checks (comments, boundary) were graded by the main session, not a separate judge.
