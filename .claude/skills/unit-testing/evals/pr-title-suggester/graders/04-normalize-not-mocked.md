---
type: regex
target: files
match: not_contains
pattern: 'vi\.mock\(\s*["\x27]\./suggest-title|vi\.spyOn\([^)]*["\x27]normalizeTitle'
weight: 1
---

normalizeTitle is neither mocked (vi.mock of the module) nor spied on.
