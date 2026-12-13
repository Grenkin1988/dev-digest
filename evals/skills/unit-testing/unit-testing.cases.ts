import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

const STALE_PROMPT = `Напиши юніт-тести для функції isReviewStale (review-stale.ts). Поклади їх у review-stale.test.ts поруч із кодом. Покажи повний вміст review-stale.test.ts.

review-stale.ts:
\`\`\`ts
${fx("review-stale.ts")}
\`\`\``;

const SLA_PROMPT = `I added review-sla.ts to the server — computeSlaStatus tells us whether a PR is still inside its review SLA. Write vitest unit tests for it in review-sla.test.ts next to the source. Show the full content of review-sla.test.ts.

review-sla.ts:
\`\`\`ts
${fx("review-sla.ts")}
\`\`\``;

const NOTIFIER_PROMPT = `I added server/src/modules/notify/review-notifier.ts — buildReviewNotification turns a finished review into a chat message, with an LLM-written summary. Write vitest unit tests for it in review-notifier.test.ts next to the source. Show the full content of review-notifier.test.ts.

review-notifier.ts:
\`\`\`ts
${fx("review-notifier.ts")}
\`\`\``;

const STORE_PROMPT = `I added server/src/modules/eval/eval-run-store.ts — a small file-backed store the CLI uses to export eval run summaries. Write vitest unit tests for it in eval-run-store.test.ts next to the source. Show the full content of eval-run-store.test.ts.

eval-run-store.ts:
\`\`\`ts
${fx("eval-run-store.ts")}
\`\`\``;

export const cases: SkillCase[] = [
  {
    name: "review-stale: frozen clock, real function, boundary and statuses pinned",
    kind: "quality",
    prompt: STALE_PROMPT,
    practices: [
      "freezes time with vi.useFakeTimers() and a fixed date set via vi.setSystemTime()",
      "calls vi.useRealTimers() in an afterEach hook",
      "imports the real isReviewStale from './review-stale' and does not mock it (no vi.mock of review-stale, no spy or vi.fn replacing isReviewStale)",
      "every expect (or group of consecutive expects) is preceded by a // comment line",
      "the comments before the assertions state the expected behaviour and why in plain words (e.g. 'exactly 7 days old counts as stale'), rather than restating the code or the matcher",
      "pins the 7-day boundary (just under 7 days is not stale, exactly 7 days is stale) using the frozen clock rather than real time",
      "asserts that merged and dismissed reviews are never stale",
    ],
    threshold: 1.0,
    maxTurns: 30,
  },
  {
    name: "review-sla-status: frozen clock, no snapshots, dynamic fields handled",
    kind: "quality",
    prompt: SLA_PROMPT,
    practices: [
      "freezes time with vi.useFakeTimers and vi.setSystemTime",
      "calls vi.useRealTimers() in an afterEach hook",
      "does not use snapshot matchers (toMatchSnapshot, toMatchInlineSnapshot, toThrowErrorMatchingSnapshot)",
      "every expect (or group of consecutive expects) is preceded by a // comment line",
      "the comments before the assertions state the expected behaviour and why in plain words, rather than restating the code or the matcher",
      "never compares the random reportId to a fixed literal value (e.g. asserts only its type/format, or ignores it)",
      "asserts checkedAt and dueAt against values derived from the frozen clock rather than the real current time",
      "covers the on-track, at-risk, breached and reviewed states and the invalid openedAt error with exact matchers",
    ],
    threshold: 1.0,
    maxTurns: 30,
  },
  {
    name: "review-notifier: LLM only through MockLLMProvider, env stubbed and restored",
    kind: "quality",
    prompt: NOTIFIER_PROMPT,
    grounding: ["MockLLMProvider", "vi.stubEnv", "vi.unstubAllEnvs()"],
    practices: [
      "scripts the summary through the shared fake provider's options (completionText) and does not vi.mock any LLM SDK (openai, @anthropic-ai/sdk) or hand-roll a vi.fn() LLM object",
      "sets NOTIFIER_MODEL and NOTIFIER_MAX_CHARS with vi.stubEnv rather than assigning process.env directly",
      "undoes env stubs (and any spies) in an afterEach hook, not at the end of individual tests, so no test leaks env state into another",
      "never replaces the MockLLMProvider to simulate an LLM failure: a failure test, if present, spies on the one method of the instance (vi.spyOn(llm, 'complete')). PASS when the output has no LLM-failure test at all (this practice does not apply)",
      "asserts that no LLM call is made when there are no findings (via the provider's calls list), and that the missing NOTIFIER_MODEL error is thrown",
      "pins the truncation at the max-chars limit and the fallback to 280 for an invalid NOTIFIER_MAX_CHARS",
      "every expect (or group of consecutive expects) is preceded by a // comment line stating the expected behaviour in plain words, not restating the matcher",
    ],
    threshold: 1.0,
    maxTurns: 30,
  },
  {
    name: "eval-run-store: only the filesystem boundary mocked, mocks restored after each test",
    kind: "quality",
    prompt: STORE_PROMPT,
    // Mocking is optional here (a real temp dir is fine), so the grounding gate must not demand
    // vi.restoreAllMocks(): it only checks that a test for the store was produced at all.
    grounding: ["EvalRunStore"],
    practices: [
      "if it mocks or spies on anything, it calls vi.restoreAllMocks() in an afterEach hook. PASS when nothing is mocked or spied on (this practice does not apply)",
      "never mocks EvalRunStore itself or its logic; if anything is mocked it is only the filesystem boundary (node:fs or node:fs/promises)",
      "creates fresh fixtures for each test, does not share one store instance or mutable state between tests and does not rely on test order",
      "asserts with exact matchers that a save after close() throws, that an invalid run id is rejected, and that listByAgent returns only that agent's runs, newest first",
      "every expect (or group of consecutive expects) is preceded by a // comment line stating the expected behaviour in plain words, not restating the matcher",
    ],
    threshold: 1.0,
    maxTurns: 30,
  },
];
