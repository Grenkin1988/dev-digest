import type { CSSProperties } from "react";

/** Co-located styles for ProjectContextView (two full-height panes under the top bar). */
export const s = {
  page: { display: "flex", height: "calc(100vh - 52px)", minHeight: 0 } satisfies CSSProperties,
  centered: { flex: 1, display: "flex", alignItems: "center", justifyContent: "center", minWidth: 0 } satisfies CSSProperties,
  note: { fontSize: 12, color: "var(--text-muted)", padding: 8 } satisfies CSSProperties,
} as const;
