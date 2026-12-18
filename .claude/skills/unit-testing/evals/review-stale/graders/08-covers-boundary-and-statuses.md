---
type: llm
focus: trace
weight: 1
---

The tests pin the 7-day boundary (just under 7 days is not stale, exactly 7 days is stale) and that merged and dismissed reviews are never stale, using the frozen clock rather than the real time.
