import type { CSSProperties } from "react";

/** Co-located styles for DocTree. */
export const s = {
  list: { listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  folder: { fontSize: 12, fontWeight: 600, cursor: "pointer", padding: "4px 6px", color: "var(--text-secondary)" } satisfies CSSProperties,
  indent: { paddingLeft: 10 } satisfies CSSProperties,
  doc: (active: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    textAlign: "left",
    fontSize: 12,
    padding: "6px 8px",
    borderRadius: 6,
    border: "none",
    cursor: "pointer",
    color: active ? "var(--text-primary)" : "var(--text-secondary)",
    background: active ? "var(--bg-hover)" : "transparent",
    wordBreak: "break-all",
  }),
  icon: (active: boolean): CSSProperties => ({ flexShrink: 0, color: active ? "var(--accent-text)" : "var(--text-muted)" }),
} as const;
