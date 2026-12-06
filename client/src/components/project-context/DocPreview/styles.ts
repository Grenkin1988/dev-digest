import type { CSSProperties } from "react";

/** Co-located styles for DocPreview. */
export const s = {
  wrap: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-surface)",
    overflow: "hidden",
  } satisfies CSSProperties,
  title: {
    padding: "8px 14px",
    fontSize: 12,
    color: "var(--text-secondary)",
    borderBottom: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  body: { padding: "12px 16px", maxHeight: 360, overflow: "auto", fontSize: 13, lineHeight: 1.55 } satisfies CSSProperties,
  bareBody: { padding: "24px 32px", fontSize: 14, lineHeight: 1.6 } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
  inert: { color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
