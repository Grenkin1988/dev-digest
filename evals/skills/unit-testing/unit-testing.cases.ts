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
];
