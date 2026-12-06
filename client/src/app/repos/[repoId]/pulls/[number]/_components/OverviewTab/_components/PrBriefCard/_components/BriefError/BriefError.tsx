"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";

const boxStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  fontSize: 13,
  color: "var(--crit)",
};
const rowStyle: React.CSSProperties = { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 };
const detailStyle: React.CSSProperties = { margin: 0, color: "var(--text-secondary)", overflowWrap: "anywhere" };
const linkStyle: React.CSSProperties = { color: "var(--accent-text)" };

interface BriefErrorProps {
  /** The headline, already translated ("Couldn't load / generate the brief."). */
  title: string;
  onRetry: () => void;
  /** Server message, shown only for a `config_error` (it names the missing key). */
  configMessage?: string | null;
  /** Link to Settings, shown with `configMessage`. */
  settingsHref?: string;
  disabled?: boolean;
}

/** Inline failure with a Retry button; a config error also names the fix and links to Settings. */
export function BriefError({ title, onRetry, configMessage, settingsHref, disabled }: BriefErrorProps) {
  const t = useTranslations("brief");
  return (
    <div style={boxStyle} role="alert">
      <div style={rowStyle}>
        <Icon.XCircle size={14} />
        <span>{title}</span>
        <Button size="sm" kind="secondary" disabled={disabled} onClick={onRetry}>
          {t("retry")}
        </Button>
      </div>
      {configMessage && (
        <p style={detailStyle}>
          {t("configError", { message: configMessage })}{" "}
          {settingsHref && (
            <Link href={settingsHref} style={linkStyle}>
              {t("openSettings")}
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
