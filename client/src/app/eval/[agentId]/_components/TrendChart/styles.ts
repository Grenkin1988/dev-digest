import type { CSSProperties } from "react";

/** Co-located styles for the trend chart. */
export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  legend: { display: "flex", gap: 18, flexWrap: "wrap", listStyle: "none", margin: 0, padding: 0, fontSize: 12.5 } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6, color: "var(--text-secondary)" } satisfies CSSProperties,
  warn: {
    padding: "8px 12px",
    borderRadius: 7,
    border: "1px solid var(--warn, var(--border-strong))",
    background: "var(--bg-surface)",
    fontSize: 13,
  } satisfies CSSProperties,
  box: { position: "relative", maxWidth: 760 } satisfies CSSProperties,
  svg: { width: "100%", height: "auto", display: "block", overflow: "visible" } satisfies CSSProperties,
  tooltip: (leftPct: number): CSSProperties => ({
    position: "absolute",
    top: 0,
    left: `${leftPct}%`,
    transform: "translate(-50%, -100%)",
    padding: "6px 10px",
    borderRadius: 6,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    fontSize: 12.5,
    whiteSpace: "nowrap",
    pointerEvents: "none",
    zIndex: 2,
  }),
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
