import type { CSSProperties } from "react";

/** Co-located styles for TabsView. */
export const s = {
  detail: { display: "flex", flexDirection: "column", gap: 12, paddingTop: 14 } satisfies CSSProperties,
  detailHead: { display: "flex", alignItems: "center", gap: 12, minWidth: 0 } satisfies CSSProperties,
  detailName: { fontWeight: 600, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } satisfies CSSProperties,
  status: (status: string): CSSProperties => ({
    fontSize: 12,
    fontWeight: 600,
    color: status === "failed" ? "var(--crit)" : status === "running" ? "var(--warn)" : status === "done" ? "var(--ok)" : "var(--text-muted)",
  }),
  meta: { fontSize: 12.5, color: "var(--text-muted)", flex: 1 } satisfies CSSProperties,
  reason: { fontSize: 13, color: "var(--crit)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
} as const;
