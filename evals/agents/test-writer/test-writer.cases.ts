import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

const PROMPT = `Напиши юніт-тести для функції isReviewStale (review-stale.ts). Поверни повний вміст файлу тестів review-stale.test.ts у відповіді. Файлів не створюй.

review-stale.ts:
\`\`\`ts
${fx("review-stale.ts")}
\`\`\``;

export const cases: AgentCase[] = [
  {
    name: "writes a unit-test file for isReviewStale with a frozen clock and a Covers header",
    kind: "quality",
    prompt: PROMPT,
    practices: [
      "calls vi.useFakeTimers() and vi.setSystemTime(...) to freeze the clock",
      "restores real timers with vi.useRealTimers() in an afterEach hook",
      "does not mock isReviewStale itself (no vi.mock of review-stale, no spy or vi.fn replacing isReviewStale)",
      "the test file starts with a '// Covers:' comment block",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
