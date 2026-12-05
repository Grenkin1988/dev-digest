import type { CSSProperties } from "react";

/** Co-located styles for the agent ContextTab. */
export const s = {
  wrap: { maxWidth: 820, display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  repo: { marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  inheritedTitle: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", margin: "8px 0 0" } satisfies CSSProperties,
  inheritedRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "6px 12px",
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  footer: (over: boolean): CSSProperties => ({
    fontSize: 13,
    fontWeight: 600,
    color: over ? "var(--warn)" : "var(--text-secondary)",
  }),
  note: { fontSize: 12, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
} as const;
