---
type: llm
focus: trace
weight: 1
---

The LLM is supplied via MockLLMProvider from server/src/adapters/mocks.ts (configured with completionText or subclassed), not a hand-rolled vi.fn object and not vi.mock of an LLM SDK.
