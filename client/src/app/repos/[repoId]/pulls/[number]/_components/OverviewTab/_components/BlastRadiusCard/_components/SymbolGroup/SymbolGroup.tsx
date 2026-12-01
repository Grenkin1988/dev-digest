import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, MonoLink } from "@devdigest/ui";
import type { DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { CRON_TONE, ENDPOINT_TONE } from "../../constants";
import { callerKey } from "../../helpers";
import { s } from "./styles";

interface SymbolGroupProps {
  impact: DownstreamImpact;
  open: boolean;
  onToggle: () => void;
  /** `owner/repo`; null when unknown, so callers render as plain text (no link). */
  repoFullName: string | null;
  /** Commit the caller lines refer to (see `linkSha`). */
  sha: string;
}

/** One changed symbol: a collapsible list of its callers plus the endpoints and crons they reach. */
export function SymbolGroup({ impact, open, onToggle, repoFullName, sha }: SymbolGroupProps) {
  const t = useTranslations("blast");
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  return (
    <div style={s.group} data-testid="blast-symbol" data-symbol={impact.symbol}>
      <button
        type="button"
        style={s.toggle}
        aria-expanded={open}
        aria-label={t(open ? "toggle.collapse" : "toggle.expand", { symbol: impact.symbol })}
        onClick={onToggle}
      >
        <Chevron size={14} />
        <Icon.Code size={13} />
        <span className="mono" style={s.symbol}>
          {impact.symbol}()
        </span>
        <span style={s.count}>{t("callerCount", { count: impact.callers.length })}</span>
      </button>
      {open && (
        <div style={s.body}>
          {impact.callers.map((c) => (
            <div key={callerKey(c)} style={s.caller} data-testid="blast-caller">
              <Icon.CornerDownRight size={12} />
              {repoFullName ? (
                <span title={t("callerLinkTitle", { file: c.file, line: c.line })}>
                  <MonoLink href={githubBlobUrl(repoFullName, sha, c.file, c.line)}>
                    {c.file}:{c.line}
                  </MonoLink>
                </span>
              ) : (
                <span className="mono">
                  {c.file}:{c.line}
                </span>
              )}
              <span style={s.callerName}>{c.name}</span>
            </div>
          ))}
          {impact.endpoints_affected.length > 0 && (
            <div style={s.chips}>
              {impact.endpoints_affected.map((e) => (
                <Badge key={e} icon="Globe" mono {...ENDPOINT_TONE}>
                  <span data-testid="blast-endpoint">{e}</span>
                </Badge>
              ))}
            </div>
          )}
          {impact.crons_affected.length > 0 && (
            <div style={s.chips}>
              {impact.crons_affected.map((j) => (
                <Badge key={j} icon="Clock" mono {...CRON_TONE}>
                  <span data-testid="blast-cron">{j}</span>
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
