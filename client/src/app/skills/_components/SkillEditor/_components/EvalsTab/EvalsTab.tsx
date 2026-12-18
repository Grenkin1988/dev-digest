/* Evals tab of the skill editor: a host agent selector and the shared eval panel for this
   skill (case list, run, single-case run, history, results; no tiles, no Compare). A skill
   run needs a host agent: the default is the first enabled agent that links the skill, and
   every workspace agent, a disabled one included, can be picked. The skill's own `enabled`
   flag never gates a run (AC-68). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { EvalSuitePanel } from "@/components/eval";
import { useAgents } from "@/lib/hooks/agents";
import { useAgentsSkillLinks } from "@/lib/hooks/skills";
import { defaultHostId, hostOptionLabel } from "./helpers";
import { s } from "./styles";

const FEATURES = { metrics: false, compare: false } as const;

export function EvalsTab({ skill }: { skill: Skill }) {
  const t = useTranslations("eval.skillEvals");
  const agentsQ = useAgents();
  const agents = agentsQ.data ?? [];
  const linksByAgent = useAgentsSkillLinks(agents.map((a) => a.id));
  // The user's pick wins; until then the default host (derived, not stored).
  const [picked, setPicked] = React.useState<string | null>(null);
  const hostAgentId = picked ?? defaultHostId(agents, linksByAgent, skill.id) ?? "";

  return (
    <div style={s.wrap}>
      <div style={s.host}>
        <label htmlFor="skill-eval-host">{t("hostLabel")}</label>
        {agentsQ.isLoading ? (
          <Skeleton height={34} width={220} />
        ) : agentsQ.isError ? (
          <ErrorState title={t("hostsError")} onRetry={() => agentsQ.refetch()} />
        ) : (
          <select
            id="skill-eval-host"
            style={s.select}
            value={hostAgentId}
            onChange={(e) => setPicked(e.target.value)}
          >
            <option value="">{t("hostPlaceholder")}</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {hostOptionLabel(a, t("hostDisabledSuffix"))}
              </option>
            ))}
          </select>
        )}
        {!agentsQ.isLoading && agents.length === 0 && !agentsQ.isError && <span>{t("noAgents")}</span>}
      </div>
      <EvalSuitePanel
        owner={{ kind: "skill", id: skill.id }}
        features={FEATURES}
        hostAgentId={hostAgentId || undefined}
      />
    </div>
  );
}
