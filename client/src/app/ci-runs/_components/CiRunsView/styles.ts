import type { CSSProperties } from "react";

/** Co-located styles for the /ci-runs screen. */
export const s = {
  wrap: { maxWidth: 1240, display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-end", gap: 16, flexWrap: "wrap" } satisfies CSSProperties,
  headText: { flex: 1, minWidth: 240, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  h1: { fontSize: 26, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
  banner: {
    padding: "10px 14px",
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    fontSize: 13.5,
  } satisfies CSSProperties,
} as const;
