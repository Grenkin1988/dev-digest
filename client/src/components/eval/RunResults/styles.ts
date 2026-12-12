import type { CSSProperties } from "react";

export const s = {
  wrap: { border: "1px solid var(--border)", borderRadius: 10, padding: 16, background: "var(--bg-elevated)" } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", gap: 12, marginBottom: 12 } satisfies CSSProperties,
  h3: { fontSize: 15, fontWeight: 700, margin: 0, flex: 1 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  name: { flex: 1, fontSize: 13.5, overflowWrap: "anywhere" } satisfies CSSProperties,
  detail: { padding: "12px 4px 4px", display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  h4: { fontSize: 13, fontWeight: 700, margin: "0 0 6px" } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  reason: { color: "var(--text-muted)" } satisfies CSSProperties,
  rationale: { color: "var(--text-secondary)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
