---
type: llm
focus: trace
weight: 1
---

The test file freezes time (vi.useFakeTimers with vi.setSystemTime, or an equivalent fixed clock) before calling computeSlaStatus, so no assertion depends on the real current time.
