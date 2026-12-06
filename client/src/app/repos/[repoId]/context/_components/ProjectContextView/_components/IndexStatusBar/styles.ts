import type { CSSProperties } from "react";

/** Co-located styles for IndexStatusBar (the panel footer). */
export const s = {
  bar: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    padding: "10px 16px",
    borderTop: "1px solid var(--border)",
    fontSize: 11,
    lineHeight: 1.5,
  } satisfies CSSProperties,
  dot: (color: string): CSSProperties => ({
    width: 7,
    height: 7,
    borderRadius: "50%",
    background: color,
    marginTop: 5,
    flexShrink: 0,
  }),
  text: (error: boolean): CSSProperties => ({ color: error ? "var(--crit)" : "var(--text-secondary)" }),
} as const;
