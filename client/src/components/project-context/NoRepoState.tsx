/* NoRepoState — shown by the agent and skill Context tabs when the workspace has no repository. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState } from "@devdigest/ui";

export function NoRepoState() {
  const t = useTranslations("context");
  const router = useRouter();
  return (
    <EmptyState
      icon="GitBranch"
      title={t("noRepo.title")}
      body={t("noRepo.body")}
      cta={t("noRepo.cta")}
      onCta={() => router.push("/onboarding")}
    />
  );
}
