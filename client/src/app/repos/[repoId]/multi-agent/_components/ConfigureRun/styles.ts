import type { CSSProperties } from "react";

/** Co-located styles for ConfigureRun. */
export const s = {
  root: { display: "flex", flexDirection: "column", gap: 22, maxWidth: 720 } satisfies CSSProperties,
  title: { fontSize: 22, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-secondary)", margin: "4px 0 0" } satisfies CSSProperties,
  step: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  stepHead: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 } satisfies CSSProperties,
  stepTitle: { fontSize: 14, fontWeight: 600 } satisfies CSSProperties,
  stepActions: { display: "flex", gap: 2 } satisfies CSSProperties,
  warning: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: "8px 12px",
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  estimate: { fontSize: 12.5, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" } satisfies CSSProperties,
  total: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
