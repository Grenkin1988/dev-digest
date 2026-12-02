import type { CSSProperties } from "react";

export const s = {
  group: { display: "flex", flexDirection: "column", gap: 6, minWidth: 0 } satisfies CSSProperties,
  toggle: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    width: "100%",
    padding: 0,
    background: "none",
    border: "none",
    cursor: "pointer",
    color: "var(--text-primary)",
    fontSize: 13,
    textAlign: "left",
  } satisfies CSSProperties,
  symbol: { fontWeight: 600, marginRight: "auto", overflowWrap: "anywhere" } satisfies CSSProperties,
  count: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  body: { display: "flex", flexDirection: "column", gap: 6, paddingLeft: 20 } satisfies CSSProperties,
  caller: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  callerName: { color: "var(--text-muted)" } satisfies CSSProperties,
  chips: { display: "flex", flexWrap: "wrap", gap: 6 } satisfies CSSProperties,
} as const;
