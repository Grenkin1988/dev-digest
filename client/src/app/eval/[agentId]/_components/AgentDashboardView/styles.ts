import type { CSSProperties } from "react";

/** Co-located styles for the agent dashboard. */
export const s = {
  page: { padding: "24px 32px 44px" } satisfies CSSProperties,
  wrap: { maxWidth: 1100, display: "flex", flexDirection: "column", gap: 24 } satisfies CSSProperties,
  toolbar: { display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" } satisfies CSSProperties,
  field: { display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  select: {
    padding: "7px 10px",
    borderRadius: 7,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    fontSize: 14,
  } satisfies CSSProperties,
  radios: { display: "inline-flex", gap: 14, border: 0, padding: 0, margin: 0 } satisfies CSSProperties,
  radio: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13, color: "var(--text-primary)" } satisfies CSSProperties,
  alert: {
    padding: "10px 14px",
    borderRadius: 8,
    border: "1px solid var(--warn, var(--border-strong))",
    background: "var(--warn-bg, var(--bg-surface))",
    fontSize: 13.5,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  section: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  h2: { fontSize: 15, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
