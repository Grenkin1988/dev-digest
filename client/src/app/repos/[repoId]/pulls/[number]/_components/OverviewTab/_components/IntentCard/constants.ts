import type { IntentConfidence } from "@devdigest/shared";

/** Badge colours per confidence level (design tokens, keyed by the contract enum). */
export const CONFIDENCE_TONE = {
  high: { color: "var(--ok)", bg: "var(--ok-bg)" },
  medium: { color: "var(--warn)", bg: "var(--warn-bg)" },
  low: { color: "var(--crit)", bg: "var(--crit-bg)" },
} as const satisfies Record<IntentConfidence, { color: string; bg: string }>;

export type ScopeTone = "in" | "out";

/** In-scope reads as "accepted" (green title and bullets); out-of-scope is muted throughout. */
export const SCOPE_TONE = {
  in: { title: "var(--ok)", bullet: "var(--ok)", text: "var(--text-secondary)" },
  out: { title: "var(--text-muted)", bullet: "var(--text-muted)", text: "var(--text-muted)" },
} as const satisfies Record<ScopeTone, { title: string; bullet: string; text: string }>;

/** Length of the short SHA shown in the stale hint. */
export const SHORT_SHA_LENGTH = 7;
