import type { CSSProperties } from "react";

export const s = {
  briefCard: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 16,
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 24,
  } satisfies CSSProperties,
  // auto-fill keeps the empty second track, so the Intent card stays half width
  // (the right slot is reserved for Blast radius) and goes full width on narrow screens.
  briefRow: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(max(320px, calc(50% - 8px)), 1fr))",
    gap: 16,
    alignItems: "start",
  } satisfies CSSProperties,
  costRow: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  descriptionBox: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    fontSize: 14,
    color: "var(--text-secondary)",
    whiteSpace: "pre-wrap",
    lineHeight: 1.55,
  } satisfies CSSProperties,
} as const;
