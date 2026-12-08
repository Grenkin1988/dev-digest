---
type: regex
target: files
match: not_contains
pattern: '(complete|completeStructured)\s*:\s*vi\.fn|vi\.mock\(\s*["\x27](openai|@anthropic-ai/sdk)'
weight: 1
---

No hand-rolled vi.fn LLM object and no vi.mock of an LLM SDK.
