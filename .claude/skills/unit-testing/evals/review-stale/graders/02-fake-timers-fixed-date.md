---
type: regex
target: files
match: contains
pattern: 'vi\.useFakeTimers\([\s\S]*vi\.setSystemTime\('
weight: 1
---

The tests freeze time with vi.useFakeTimers() and a fixed date set via vi.setSystemTime().
