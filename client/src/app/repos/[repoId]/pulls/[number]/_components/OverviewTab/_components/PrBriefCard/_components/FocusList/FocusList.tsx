"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReviewFocusItem } from "@devdigest/shared";
import { diffHref } from "../../helpers";

const listStyle: React.CSSProperties = {
  margin: 0,
  paddingLeft: 22,
  display: "flex",
  flexDirection: "column",
  gap: 6,
  fontSize: 13,
  color: "var(--text-secondary)",
};
const linkStyle: React.CSSProperties = { color: "var(--accent-text)", overflowWrap: "anywhere" };
const mutedStyle: React.CSSProperties = { fontSize: 13, color: "var(--text-muted)", margin: 0 };

/** Ordered review-focus items; each is a link into Files changed at its line. */
export function FocusList({ items, base }: { items: readonly ReviewFocusItem[]; base: string }) {
  const t = useTranslations("brief");
  if (items.length === 0) return <p style={mutedStyle}>{t("noFocus")}</p>;
  return (
    <ol style={listStyle}>
      {items.map((item, i) => (
        <li key={`${item.file}:${item.line}#${i}`}>
          <Link href={diffHref(base, item.file, item.line)} className="mono" style={linkStyle}>
            {item.file}:{item.line}
          </Link>{" "}
          <span>— {item.reason}</span>
        </li>
      ))}
    </ol>
  );
}
