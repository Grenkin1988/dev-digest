import type { CSSProperties } from "react";

/** Co-located styles for the skill Evals tab. */
export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  host: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  select: {
    padding: "7px 10px",
    borderRadius: 7,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    fontSize: 14,
    minWidth: 220,
  } satisfies CSSProperties,
} as const;
