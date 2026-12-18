---
type: regex
target: files
match: contains
pattern: 'afterEach\([\s\S]{0,300}vi\.useRealTimers\('
weight: 1
---

An afterEach calls vi.useRealTimers().
