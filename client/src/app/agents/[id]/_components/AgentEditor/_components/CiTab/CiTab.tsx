/* CiTab — agent editor "CI" tab: the CI gate policy, where the agent is installed in CI, its recent
   CI runs, and the entry to the Export wizard. Server state only through the CI/agent hooks. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, SectionLabel } from "@devdigest/ui";
import type { Agent, CiFailOn } from "@devdigest/shared";
import { CiRunsTable, isGithubUrl } from "@/components/ci-runs-table";
import { useUpdateAgent } from "@/lib/hooks/agents";
import { useCiInstallations, useCiRuns } from "@/lib/hooks/ci";
import { CI_FAIL_ON_VALUES } from "../ConfigTab/constants";
import { ExportWizard } from "./_components/ExportWizard";
import { isOutdated } from "./helpers";
import { s } from "./styles";

export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci.ciTab");
  const ta = useTranslations("agents");
  const [wizardOpen, setWizardOpen] = React.useState(false);
  const update = useUpdateAgent();
  const installations = useCiInstallations(agent.id);
  const runs = useCiRuns(agent.id);
  const installed = installations.data ?? [];

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <div style={s.headText}>
          <h2 style={s.h2}>{t("heading")}</h2>
          <p style={s.subtitle}>{t("subtitle")}</p>
        </div>
        <Button kind="primary" icon="Workflow" onClick={() => setWizardOpen(true)}>
          {t("addToCi")}
        </Button>
      </div>

      <div style={s.failOnRow}>
        <label htmlFor="ci-fail-on" style={{ fontSize: 13, fontWeight: 600 }}>
          {t("failOnLabel")}
        </label>
        <select
          id="ci-fail-on"
          aria-label={t("failOnLabel")}
          style={s.select}
          value={agent.ci_fail_on}
          disabled={update.isPending}
          onChange={(e) => update.mutate({ id: agent.id, patch: { ci_fail_on: e.target.value as CiFailOn } })}
        >
          {CI_FAIL_ON_VALUES.map((v) => (
            <option key={v} value={v}>
              {ta(`config.ciFailOnOptions.${v}`)}
            </option>
          ))}
        </select>
      </div>

      <section style={s.section} aria-label={t("installations")}>
        <SectionLabel icon="GitPullRequest">{t("installations")}</SectionLabel>
        {installations.isLoading ? null : installed.length === 0 ? (
          <div style={s.empty}>
            <span>{t("notInCiTitle")}</span>
            <Button kind="secondary" size="sm" onClick={() => setWizardOpen(true)}>
              {t("addToCi")}
            </Button>
          </div>
        ) : (
          <ul style={s.list}>
            {installed.map((i) => (
              <li key={i.id} style={s.item}>
                <span style={s.repo}>{i.repo}</span>
                <span style={s.muted}>GitHub Actions</span>
                <Badge>{t(`status.${i.status}`)}</Badge>
                <Badge mono>{t("version", { version: i.exported_version })}</Badge>
                {isOutdated(i.exported_version, agent.version) && (
                  <Badge color="var(--warn)">{t("outdated")}</Badge>
                )}
                {isGithubUrl(i.pr_url) && (
                  <a href={i.pr_url} target="_blank" rel="noopener noreferrer" style={s.link}>
                    {t("prLink")}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section style={s.section} aria-label={t("recentRuns")}>
        <SectionLabel icon="History">{t("recentRuns")}</SectionLabel>
        {(runs.data ?? []).length === 0 ? (
          <div style={s.muted}>{t("noRuns")}</div>
        ) : (
          <CiRunsTable runs={runs.data ?? []} />
        )}
      </section>

      {wizardOpen && <ExportWizard agent={agent} onClose={() => setWizardOpen(false)} />}
    </div>
  );
}
