import type { CSSProperties } from "react";

/** Co-located styles for DocRow. */
export const s = {
  row: (attached: boolean, dragging: boolean, over: boolean, missing: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid " + (over ? "var(--accent)" : missing ? "var(--warn)" : "var(--border)"),
    background: "var(--bg-elevated)",
    opacity: dragging ? 0.4 : attached ? 1 : 0.8,
  }),
  handle: (enabled: boolean): CSSProperties => ({
    color: "var(--text-muted)",
    cursor: enabled ? "grab" : "default",
    visibility: enabled ? "visible" : "hidden",
    display: "inline-flex",
    background: "transparent",
    border: "none",
    padding: 0,
  }),
  name: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  folder: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  warn: { fontSize: 12, color: "var(--warn)" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  linkBtn: {
    fontSize: 12,
    padding: "3px 8px",
    borderRadius: 6,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    color: "var(--text-primary)",
    cursor: "pointer",
  } satisfies CSSProperties,
} as const;
