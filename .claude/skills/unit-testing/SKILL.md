---
name: unit-testing
description: Rules for writing plain unit tests (`*.test.ts`, Vitest) in DevDigest server, reviewer-core and mcp-server - fixed clock, cleanup after each test, mocking only I/O boundaries, LLM through the fake provider, no snapshots of dynamic output, an expected-behaviour comment before every assertion. Use whenever you write or change a `*.test.ts`. Not for `*.it.test.ts` (Postgres), client component tests (use react-testing-library) or e2e flows.
---

# Unit testing (`*.test.ts`)

Scope: hermetic unit tests only. DB-backed `*.it.test.ts`, client RTL tests and `e2e/` flows
have their own rules. Philosophy and suite map: root `TESTING.md`.

## Rules

### 1. Fixed clock
A test never reads the real time. If the code under test calls `Date.now()`, `new Date()` or
timers, freeze it:

```ts
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-15T10:00:00.000Z'));
});
```

Advance time explicitly (`vi.advanceTimersByTimeAsync`) instead of sleeping. Never use a real
`setTimeout`/`sleep` to wait for something.

### 2. Clean up after every test
Whatever a test starts or changes, it puts back, in `afterEach`:

```ts
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
```

Also close what you opened (`await app.close()`, temp dirs, listeners). Build fresh fixtures
per test (a factory or `beforeEach`), never share mutable state between tests, and don't rely
on test order.

### 3. Mock only I/O boundaries
Replace only what talks to the outside world: LLM, GitHub, git, embeddings, network/`fetch`,
filesystem, secrets, auth. Use the ready-made fakes in `server/src/adapters/mocks.ts` and
`server/test/fake-auth.ts`. Never mock the unit under test, its pure collaborators, or
internal helpers of the same module - run them for real. Don't mock Drizzle; that belongs in
an `*.it.test.ts`.

### 4. LLM only through the fake provider
No test calls a real model and no test needs an API key. Inject `MockLLMProvider` from
`server/src/adapters/mocks.ts` (script its output with `MockLLMOptions`) and assert on
`provider.calls` when the request matters. The constructor takes the provider id first,
then the options: `new MockLLMProvider('openai', { completionText: 'Summary.' })` for
`complete`, `{ structured: fixture }` for `completeStructured`. Don't hand-roll `vi.fn()` LLM objects and don't
`vi.mock` an SDK (`openai`, `@anthropic-ai/sdk`): a hand-made stub drifts from the real
`LLMProvider` contract, the shared fake doesn't.

When the case needs behaviour the options can't script - the call rejects, times out, or
answers differently on the second call - keep the fake and spy on that one method of the
instance, so everything else stays real:

```ts
const llm = new MockLLMProvider();
vi.spyOn(llm, 'complete').mockRejectedValueOnce(new Error('rate limited'));
```

Restore it in `afterEach` (`vi.restoreAllMocks()`, rule 2). Error and fallback paths are
usually the edge that matters, so don't leave them untested because the fake has no option
for them.

### 5. No snapshots of dynamic output
No `toMatchSnapshot` / `toMatchInlineSnapshot` on anything that changes between runs:
timestamps, ids/uuids, durations, token or cost numbers, absolute paths, ordering of
unordered collections, LLM text. Assert the specific fields that matter with exact matchers.
If a value is dynamic and irrelevant, leave it out of the assertion; if it is relevant, make
it deterministic first (rule 1, a fixed id factory). Never `vitest -u` to make a snapshot
pass.

### 6. Expected-behaviour comment before every assertion
Each `expect(...)` (or group of `expect`s pinning one behaviour) is preceded by a one-line
comment stating the expected behaviour in plain words - what should be true and why - not a
restatement of the code:

```ts
// An expired token is rejected, so no review run is created.
expect(res.statusCode).toBe(401);
expect(runs.list()).toHaveLength(0);
```

Test names say *what scenario*, the comment says *what outcome and why*.

## Always
- One happy path plus the edge that matters (`TESTING.md`); no test per line of code.
- Pin a limit or default with input that passes only at that exact value: for a default page
  size of 50, send 51 items and expect 50 back. 30 items pass under any limit >= 30 and
  prove nothing. The same holds for a fallback after an invalid setting.
- Exact matchers; never weaken a test (`.skip`, `.only`, `.todo`, `it.fails`, looser regex,
  raised timeouts).
- ESM: relative imports keep the `.js` extension.
- Run the focused file (`pnpm exec vitest run <path>`) and `pnpm typecheck` after writing.
