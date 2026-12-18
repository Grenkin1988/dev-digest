import type { CSSProperties } from "react";

/** Metric colours: recall blue, precision green, citation amber (the design's three series). */
export const METRIC_COLOR = {
  recall: "var(--accent)",
  precision: "var(--ok)",
  citation_accuracy: "var(--warn)",
} as const;

const label: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: "0.07em",
  textTransform: "uppercase",
  color: "var(--text-muted)",
};

/** Co-located styles for the /eval overview. */
export const s = {
  wrap: { maxWidth: 1240, display: "flex", flexDirection: "column", gap: 28 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-end", gap: 16, flexWrap: "wrap" } satisfies CSSProperties,
  headText: { flex: 1, minWidth: 240, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  h1: { fontSize: 26, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
  summary: { fontSize: 13, color: "var(--text-secondary)", minHeight: 20, marginTop: -16 } satisfies CSSProperties,
  section: { display: "flex", flexDirection: "column" } satisfies CSSProperties,
  rows: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,

  card: {
    display: "grid",
    gridTemplateColumns: "44px minmax(0, 1fr) 96px repeat(3, 88px) 16px",
    alignItems: "center",
    columnGap: 20,
    padding: "18px 20px",
    borderRadius: 10,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    textDecoration: "none",
  } satisfies CSSProperties,
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: 9,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "var(--accent-bg)",
    color: "var(--accent)",
  } satisfies CSSProperties,
  identity: { minWidth: 0, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  nameLine: { display: "flex", alignItems: "center", gap: 10, minWidth: 0 } satisfies CSSProperties,
  name: {
    fontSize: 17,
    fontWeight: 700,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  sub: {
    fontSize: 13.5,
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  spark: { display: "flex", justifyContent: "flex-end" } satisfies CSSProperties,
  metric: { display: "flex", flexDirection: "column", alignItems: "center", gap: 2 } satisfies CSSProperties,
  metricLabel: label,
  metricValue: { fontSize: 22, fontWeight: 700 } satisfies CSSProperties,
  chevron: { color: "var(--text-muted)" } satisfies CSSProperties,

  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  tableCard: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    overflowX: "auto",
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 14 } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
    border: 0,
  } satisfies CSSProperties,
  td: { padding: "16px 20px", borderTop: "1px solid var(--border)", whiteSpace: "nowrap" } satisfies CSSProperties,
  tdFirst: { padding: "16px 20px", whiteSpace: "nowrap" } satisfies CSSProperties,
  agentCell: { display: "flex", alignItems: "center", gap: 8, fontWeight: 700 } satisfies CSSProperties,
  timeCell: { color: "var(--text-secondary)" } satisfies CSSProperties,
  version: { color: "var(--accent)" } satisfies CSSProperties,
  barCell: { display: "flex", alignItems: "center", gap: 12, minWidth: 150 } satisfies CSSProperties,
  bar: { width: 100, flexShrink: 0 } satisfies CSSProperties,
  barValue: { fontSize: 13, color: "var(--text-secondary)", width: 34, textAlign: "right" } satisfies CSSProperties,
  pass: { fontWeight: 700 } satisfies CSSProperties,
} as const;
