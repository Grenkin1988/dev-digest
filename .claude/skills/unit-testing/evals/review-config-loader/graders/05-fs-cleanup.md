---
type: regex
target: files
match: contains
pattern: 'afterEach\([\s\S]{0,400}(\brm\(|rmSync\(|vi\.restoreAllMocks\(|vi\.resetAllMocks\(|mockReset\()'
weight: 1
---

An afterEach removes the temp dir (rm/rmSync) or resets the fs mocks.
