import { DEFAULT_TAB, TAB_KEYS, type SkillTab } from "./constants";

/** The editor tab from `?tab`, falling back to Config for unknown values. */
export function resolveTab(raw: string | null): SkillTab {
  return raw && (TAB_KEYS as readonly string[]).includes(raw) ? (raw as SkillTab) : DEFAULT_TAB;
}

/** Rough token estimate (about 4 chars per token) — the same rule the server run log uses. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** `2026-05-30` from an ISO timestamp. */
export function formatDate(iso: string): string {
  return iso.slice(0, 10);
}

