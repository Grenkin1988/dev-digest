# Skill Benchmark: unit-testing — case review-stale (iteration 4)

Prompt: «Напиши юніт-тести для функції isReviewStale» (review-stale.ts), 1 run per configuration.

| Check | With skill | Without skill |
|-------|-----------|---------------|
| test file exists | PASS | PASS |
| useFakeTimers + fixed date via setSystemTime | PASS | PASS |
| useRealTimers in afterEach | PASS | PASS |
| isReviewStale not mocked | PASS | PASS |
| imports the real function | PASS | PASS |
| comment before every expect (regex) | PASS | FAIL (mutation test: 3 lines between comment and expect) |
| comments state behaviour + why (LLM) | PASS | PASS |
| boundary + merged/dismissed covered (LLM) | PASS | PASS |
| tests pass | PASS (6/6) | PASS (10/10) |
| **Total** | **9/9** | **8/9** |

Notes: n=1 per config, so the gap is anecdotal. This case is easy for the baseline: every
requirement except the strict comment regex is met without the skill. The only miss is the
"does not mutate the review" test, where the comment sits above a 3-line setup, not directly
above the expect. The case discriminates weakly; the skill's gain here is the stricter comment
discipline, not the fake timers.
