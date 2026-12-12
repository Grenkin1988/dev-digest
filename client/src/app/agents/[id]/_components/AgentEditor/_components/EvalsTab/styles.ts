import type { CSSProperties } from "react";

/** Co-located styles for the Evals tab shell. */
export const s = {
  wrap: { maxWidth: 1040, display: "flex", flexDirection: "column", gap: 28 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  progress: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  section: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  h3: { fontSize: 15, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
