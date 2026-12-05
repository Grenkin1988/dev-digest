import type { CSSProperties } from "react";

export const s = {
  item: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    padding: "10px 12px",
    border: "1px solid var(--border)",
    borderRadius: 7,
    background: "var(--bg-surface)",
    minWidth: 0,
  } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 } satisfies CSSProperties,
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    fontWeight: 600,
    color: "var(--text-primary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  explanation: {
    margin: 0,
    fontSize: 13,
    lineHeight: 1.5,
    color: "var(--text-secondary)",
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
  } satisfies CSSProperties,
  refs: {
    margin: 0,
    padding: 0,
    listStyle: "none",
    display: "flex",
    flexDirection: "column",
    gap: 2,
    fontSize: 12,
  } satisfies CSSProperties,
  link: { color: "var(--accent-text)", overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
