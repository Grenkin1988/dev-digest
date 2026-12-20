import type { CSSProperties } from "react";

/** Co-located styles for MultiRunResults. */
export const s = {
  head: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 18 } satisfies CSSProperties,
  title: { fontSize: 22, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  metaRow: { display: "flex", alignItems: "center", gap: 12, marginTop: 6, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  prLink: { color: "var(--accent)", textDecoration: "none", fontWeight: 600 } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  switch: { display: "flex", gap: 2 } satisfies CSSProperties,
  configureLink: { fontSize: 13, color: "var(--text-secondary)", textDecoration: "none" } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  errorLink: { display: "block", textAlign: "center", fontSize: 13, color: "var(--accent)" } satisfies CSSProperties,
} as const;
