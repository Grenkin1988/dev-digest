import type { CSSProperties } from "react";

export const s = {
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 } satisfies CSSProperties,
  tile: {
    padding: "14px 16px",
    borderRadius: 10,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  label: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)" } satisfies CSSProperties,
  value: { fontSize: 26, fontWeight: 700, margin: "6px 0 2px" } satisfies CSSProperties,
  spark: { marginTop: 8 } satisfies CSSProperties,
  delta: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
