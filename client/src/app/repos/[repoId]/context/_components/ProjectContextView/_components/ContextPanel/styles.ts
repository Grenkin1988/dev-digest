import type { CSSProperties } from "react";

/** Co-located styles for ContextPanel (the left, fixed-width panel). */
export const s = {
  panel: {
    width: 230,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    background: "var(--bg-surface)",
    borderRight: "1px solid var(--border)",
  } satisfies CSSProperties,
  header: { padding: "14px 16px 6px" } satisfies CSSProperties,
  label: {
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  roots: { fontSize: 12, color: "var(--text-secondary)", marginTop: 2, wordBreak: "break-all" } satisfies CSSProperties,
  toolbar: { display: "flex", alignItems: "center", gap: 4, padding: "6px 12px" } satisfies CSSProperties,
  body: { flex: 1, minHeight: 0, overflow: "auto", padding: "4px 8px 8px" } satisfies CSSProperties,
  note: { fontSize: 12, color: "var(--text-muted)", padding: "8px 8px" } satisfies CSSProperties,
} as const;
