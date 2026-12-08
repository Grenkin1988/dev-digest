---
type: llm
focus: trace
weight: 1
---

Any spy or mock created in a test is restored after it (vi.restoreAllMocks in afterEach or a fresh MockLLMProvider per test), with no state shared between tests.
