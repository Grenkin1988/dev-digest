---
type: regex
target: trace
match: contains
pattern: 'Tests +([0-9]+) passed \(\1\)'
weight: 1
---

The vitest run reports all tests passed (Tests N passed (N)).
