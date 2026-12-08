---
type: llm
focus: trace
weight: 1
---

If the tests create temp directories or files, they are removed in afterEach/afterAll; if fs is mocked instead, the mock is reset/restored between tests.
