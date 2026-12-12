import type { CSSProperties } from "react";

export const s = {
  wrap: { border: "1px solid var(--border)", borderRadius: 10, padding: 16, background: "var(--bg-elevated)" } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", gap: 12, marginBottom: 12 } satisfies CSSProperties,
  h3: { fontSize: 15, fontWeight: 700, margin: 0, flex: 1 } satisfies CSSProperties,
  warn: {
    padding: "8px 12px",
    marginBottom: 12,
    borderRadius: 7,
    border: "1px solid var(--warn, var(--border-strong))",
    background: "var(--bg-surface)",
    fontSize: 13,
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13, marginBottom: 16 } satisfies CSSProperties,
  th: { textAlign: "left", padding: "6px 10px", fontSize: 12, color: "var(--text-muted)", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  td: { padding: "6px 10px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  promoteRow: { display: "flex", gap: 24, flexWrap: "wrap", marginBottom: 16 } satisfies CSSProperties,
  promoteItem: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  reason: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  h4: { fontSize: 13, fontWeight: 700, margin: "0 0 8px" } satisfies CSSProperties,
  pre: { margin: 0, padding: "8px 0", fontSize: 12.5, lineHeight: "19px", overflow: "auto", border: "1px solid var(--border)", borderRadius: 7 } satisfies CSSProperties,
  line: (kind: "same" | "add" | "del"): CSSProperties => ({
    padding: "0 12px",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    background:
      kind === "add"
        ? "color-mix(in srgb, var(--ok) 14%, transparent)"
        : kind === "del"
          ? "color-mix(in srgb, var(--crit) 14%, transparent)"
          : "transparent",
    color: kind === "same" ? "var(--text-secondary)" : "var(--text-primary)",
  }),
  sign: { display: "inline-block", width: 16, color: "var(--text-muted)" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
