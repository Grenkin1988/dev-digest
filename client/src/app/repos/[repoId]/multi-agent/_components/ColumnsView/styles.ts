import type { CSSProperties } from "react";

/** Co-located styles for ColumnsView. */
export const s = {
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14, alignItems: "start" } satisfies CSSProperties,
  column: { border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-elevated)", display: "flex", flexDirection: "column", minWidth: 0 } satisfies CSSProperties,
  header: { padding: "12px 14px", borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  nameRow: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } satisfies CSSProperties,
  name: { fontWeight: 600, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } satisfies CSSProperties,
  status: (status: string): CSSProperties => ({
    fontSize: 12,
    fontWeight: 600,
    color: status === "failed" ? "var(--crit)" : status === "running" ? "var(--warn)" : status === "done" ? "var(--ok)" : "var(--text-muted)",
  }),
  cost: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  reason: { fontSize: 12.5, color: "var(--crit)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } satisfies CSSProperties,
  body: { padding: "10px 14px", display: "flex", flexDirection: "column", gap: 10, minHeight: 60 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  finding: { display: "flex", flexDirection: "column", gap: 3, minWidth: 0 } satisfies CSSProperties,
  findingHead: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 } satisfies CSSProperties,
  findingTitle: { fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } satisfies CSSProperties,
  findingLoc: { fontSize: 12, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } satisfies CSSProperties,
  footer: { padding: "8px 14px", borderTop: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } satisfies CSSProperties,
  count: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
