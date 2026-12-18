---
type: regex
target: files
match: not_contains
pattern: 'vi\.mock\(\s*["\x27]\./review-config|vi\.spyOn\([^)]*["\x27]mergeConfig'
weight: 1
---

mergeConfig is neither mocked (vi.mock of the module) nor spied on.
