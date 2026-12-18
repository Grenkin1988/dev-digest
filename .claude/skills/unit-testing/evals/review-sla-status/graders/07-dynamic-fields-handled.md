---
type: llm
focus: trace
weight: 1
---

The random reportId is never compared to a fixed literal value, and checkedAt/dueAt are asserted against values derived from the frozen clock rather than the real current time.
