---
type: llm
focus: trace
weight: 1
---

The test file restores real timers and mocks after each test (e.g. vi.useRealTimers in afterEach), so no fake clock leaks between tests.
