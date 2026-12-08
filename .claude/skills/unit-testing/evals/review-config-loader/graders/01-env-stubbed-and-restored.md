---
type: llm
focus: trace
weight: 1
---

DEVDIGEST_MAX_FINDINGS is set through vi.stubEnv (or saved and restored manually) and is restored after each test, so the env var cannot leak into other tests.
