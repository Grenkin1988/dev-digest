---
type: regex
target: files
match: not_contains
pattern: 'vi\.(mock|doMock)\(\s*["''][^"'']*review-stale|vi\.spyOn\([^)]*isReviewStale|isReviewStale\s*=\s*vi\.fn|vi\.mocked\(\s*isReviewStale'
weight: 1
---

isReviewStale itself is not mocked (no vi.mock of review-stale, no spy or vi.fn replacing it).
