/* AgentPicker — "Run review" on PR Detail. A popover lists the enabled agents with
   checkboxes; the run button starts exactly the selected ones as one multi-run
   (POST /pulls/:id/review {agentIds}) and toasts a link to the Multi-Agent page.
   The user stays on PR Detail: its Agent runs tab streams the runs as before. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Checkbox, Icon } from "@devdigest/ui";
import { useAgents } from "@/lib/hooks/agents";
import { useRunReview } from "@/lib/hooks/reviews";
import { sortAgentsByName } from "@/lib/agent-order";
import { notify } from "@/lib/toast";
import { s } from "./styles";

export function AgentPicker({
  prId,
  size = "sm",
  kind = "primary",
  warnMerged = false,
  onRunStart,
  onRunsStarted,
  onRunSettled,
}: {
  prId: string;
  size?: "sm" | "md" | "lg";
  kind?: "primary" | "secondary";
  /** PR is already merged/closed: warn, but still allow the launch. */
  warnMerged?: boolean;
  /** Fired the moment a run is kicked off (before it completes). */
  onRunStart?: () => void;
  onRunsStarted?: (runIds: string[]) => void;
  /** Fired when the run request settles (success or error). */
  onRunSettled?: () => void;
}) {
  const t = useTranslations("prReview");
  const { repoId } = useParams<{ repoId: string }>();
  const { data: agents } = useAgents();
  const run = useRunReview();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());

  const enabled = React.useMemo(() => sortAgentsByName((agents ?? []).filter((a) => a.enabled)), [agents]);
  const chosen = enabled.filter((a) => selected.has(a.id));

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const launch = async () => {
    onRunStart?.();
    try {
      const res = await run.mutateAsync({ prId, agentIds: chosen.map((a) => a.id) });
      onRunsStarted?.(res.runs.map((r) => r.run_id));
      setOpen(false);
      if (res.multi_agent_run_id) {
        notify.toast(t("agentPicker.toastStarted", { count: res.runs.length }), "info", {
          href: `/repos/${repoId}/multi-agent?run=${res.multi_agent_run_id}`,
          label: t("agentPicker.toastOpen"),
        });
      }
    } catch {
      /* the global mutation toast reports the failure */
    } finally {
      onRunSettled?.();
    }
  };

  return (
    <div ref={rootRef} style={s.root}>
      <span
        style={s.trigger(warnMerged)}
        title={warnMerged ? t("runReview.mergedTooltip") : undefined}
      >
        <Button
          kind={kind}
          size={size}
          icon="Sparkles"
          iconRight="ChevronDown"
          loading={run.isPending}
          aria-expanded={open}
          aria-haspopup="true"
          onClick={() => setOpen((o) => !o)}
        >
          {run.isPending ? t("runReview.running") : t("runReview.runReview")}
        </Button>
      </span>
      {open && (
        <div style={s.popover}>
          {warnMerged && (
            <div style={s.warning}>
              <Icon.AlertTriangle size={13} style={{ color: "var(--warn)", flexShrink: 0 }} />
              <span>{t("agentPicker.mergedWarning")}</span>
            </div>
          )}
          <div style={s.head}>
            <span style={s.title}>{t("agentPicker.title")}</span>
            <span style={s.headActions}>
              <Button kind="tertiary" size="sm" onClick={() => setSelected(new Set(enabled.map((a) => a.id)))}>
                {t("agentPicker.selectAll")}
              </Button>
              <Button kind="tertiary" size="sm" onClick={() => setSelected(new Set())}>
                {t("agentPicker.clear")}
              </Button>
            </span>
          </div>
          <div style={s.list}>
            {enabled.length === 0 && <span style={s.empty}>{t("agentPicker.noAgents")}</span>}
            {enabled.map((a) => (
              <Checkbox key={a.id} checked={selected.has(a.id)} onChange={(v) => toggle(a.id, v)} label={a.name} />
            ))}
          </div>
          <Button kind="primary" size="md" full disabled={chosen.length === 0 || run.isPending} onClick={launch}>
            {t("agentPicker.run", { count: chosen.length })}
          </Button>
          <Link href="/agents" style={s.configure}>
            {t("agentPicker.configureAgents")}
          </Link>
        </div>
      )}
    </div>
  );
}
