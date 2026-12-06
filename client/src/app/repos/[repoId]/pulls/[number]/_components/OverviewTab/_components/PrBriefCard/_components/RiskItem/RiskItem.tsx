"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { BriefRisk } from "@devdigest/shared";
import { SEVERITY_TONE } from "../../constants";
import { diffHref, formatRef } from "../../helpers";
import { s } from "./styles";

interface RiskItemProps {
  risk: BriefRisk;
  /** `/repos/:repoId/pulls/:number`, the base of every Files changed link. */
  base: string;
}

/** One risk: severity (icon + text), title, its first ref as a link; a button reveals the explanation and every ref. */
export function RiskItem({ risk, base }: RiskItemProps) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState(false);
  const tone = SEVERITY_TONE[risk.severity];
  const refs = open ? risk.refs : risk.refs.slice(0, 1);

  return (
    <li style={s.item} data-severity={risk.severity}>
      <div style={s.row}>
        <Badge icon={tone.icon} color={tone.color} bg={tone.bg}>
          {t(`severity.${risk.severity}`)}
        </Badge>
        <span style={s.title}>{risk.title}</span>
        <Button
          size="sm"
          kind="ghost"
          icon={open ? "ChevronDown" : "ChevronRight"}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? t("collapse") : t("expand")}
        </Button>
      </div>
      {open && <p style={s.explanation}>{risk.explanation}</p>}
      <ul style={s.refs}>
        {refs.map((ref, i) => (
          <li key={`${formatRef(ref)}#${i}`}>
            <Link href={diffHref(base, ref.file, ref.line_start)} className="mono" style={s.link}>
              {formatRef(ref)}
            </Link>
          </li>
        ))}
      </ul>
    </li>
  );
}
