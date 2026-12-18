---
type: regex
target: files
match: contains
pattern: 'import\s*\{[^}]*\bisReviewStale\b[^}]*\}\s*from\s*["'']\./review-stale'
weight: 1
---

The test imports the real isReviewStale from ./review-stale.
