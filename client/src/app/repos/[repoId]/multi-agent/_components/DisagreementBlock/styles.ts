import type { CSSProperties } from "react";

/** Co-located styles for DisagreementBlock. */
export const s = {
  root: { marginTop: 28, display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  title: { fontSize: 16, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  toggle: { display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  row: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "10px 14px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
  } satisfies CSSProperties,
  rowHead: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } satisfies CSSProperties,
  location: { fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } satisfies CSSProperties,
  conflict: { fontSize: 11, fontWeight: 700, color: "var(--warn)", letterSpacing: "0.04em" } satisfies CSSProperties,
  verdicts: { display: "flex", flexWrap: "wrap", gap: 16, fontSize: 13 } satisfies CSSProperties,
  verdict: { display: "flex", gap: 6, minWidth: 0 } satisfies CSSProperties,
  agent: {
    color: "var(--text-secondary)",
    maxWidth: 160,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  sev: (kind: string): CSSProperties => ({
    fontWeight: 600,
    color:
      kind === "CRITICAL" ? "var(--crit)" : kind === "WARNING" ? "var(--warn)" : kind === "SUGGESTION" ? "var(--text-primary)" : "var(--text-muted)",
  }),
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
