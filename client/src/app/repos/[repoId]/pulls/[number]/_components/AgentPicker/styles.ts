import type { CSSProperties } from "react";

/** Co-located styles for AgentPicker. */
export const s = {
  root: { position: "relative", display: "inline-block" } satisfies CSSProperties,
  trigger: (dim: boolean): CSSProperties => ({ display: "inline-block", opacity: dim ? 0.6 : 1 }),
  popover: {
    position: "absolute",
    top: "calc(100% + 6px)",
    right: 0,
    width: 260,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-strong)",
    borderRadius: 9,
    boxShadow: "var(--shadow-modal)",
    padding: 10,
    zIndex: 40,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  } satisfies CSSProperties,
  warning: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } satisfies CSSProperties,
  title: {
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  headActions: { display: "flex", gap: 2 } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 8, maxHeight: 240, overflowY: "auto" } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  configure: {
    fontSize: 12.5,
    color: "var(--text-secondary)",
    textDecoration: "none",
  } satisfies CSSProperties,
} as const;
