/* EvalCaseModal — create an eval case from a finding (draft prefilled by the
   server, nothing saved until Save), start a new one by hand (Case Editor), or edit
   an existing case of an agent or a skill. Everything the draft, the diff and the PR
   meta carry is untrusted and rendered as plain text in inputs, never as HTML or Markdown. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Modal, Skeleton } from "@devdigest/ui";
import type { EvalCaseListItem } from "@devdigest/shared";
import { useEvalCaseDraft, type EvalOwner } from "@/lib/hooks/eval";
import { DialogFrame } from "./_components/DialogFrame";
import { CaseForm } from "./_components/CaseForm";
import { caseToForm, draftToForm, emptyForm } from "./helpers";
import { s } from "./styles";

/** `hostAgentId` is the skill editor's chosen host agent; a skill run needs one (AC-59). */
export type EvalCaseModalSource =
  | { kind: "finding"; findingId: string }
  | { kind: "new"; owner: EvalOwner; hostAgentId?: string | undefined }
  | { kind: "case"; owner: EvalOwner; caseData: EvalCaseListItem; hostAgentId?: string | undefined };

export function EvalCaseModal({ source, onClose }: { source: EvalCaseModalSource; onClose: () => void }) {
  const t = useTranslations("eval");

  // Give focus back to whatever opened the dialog once it closes.
  React.useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => opener?.focus?.();
  }, []);

  if (source.kind === "case") {
    return (
      <CaseForm
        title={t("caseModal.editTitle")}
        initial={caseToForm(source.caseData)}
        mode={{ kind: "edit", caseData: source.caseData, owner: source.owner, hostAgentId: source.hostAgentId }}
        notices={{ duplicate: false, diff: null }}
        onClose={onClose}
      />
    );
  }
  if (source.kind === "new") {
    return (
      <CaseForm
        title={t("caseModal.newTitle")}
        initial={emptyForm(source.owner.id)}
        mode={{ kind: "create", owner: source.owner, findingId: null, hostAgentId: source.hostAgentId }}
        notices={{ duplicate: false, diff: null }}
        onClose={onClose}
      />
    );
  }
  return <FromFinding findingId={source.findingId} onClose={onClose} />;
}

function FromFinding({ findingId, onClose }: { findingId: string; onClose: () => void }) {
  const t = useTranslations("eval");
  const { data: draft, isLoading, isError, refetch } = useEvalCaseDraft(findingId);

  if (draft) {
    return (
      <CaseForm
        title={t("caseModal.title")}
        initial={draftToForm(draft)}
        mode={{ kind: "create", owner: null, findingId: draft.source_finding_id }}
        notices={{ duplicate: draft.existing_case_id !== null, diff: draft.diff_notice }}
        onClose={onClose}
      />
    );
  }
  return (
    <DialogFrame onClose={onClose}>
      <Modal
        width={760}
        title={t("caseModal.title")}
        onClose={onClose}
        footer={
          <div style={s.footer}>
            <Button kind="ghost" onClick={onClose}>
              {t("caseModal.cancel")}
            </Button>
          </div>
        }
      >
        <div style={s.center}>
          {isLoading && !isError ? (
            <div aria-busy="true" aria-label={t("caseModal.loading")}>
              <Skeleton height={20} width={280} />
              <Skeleton height={140} style={{ marginTop: 12 }} />
            </div>
          ) : (
            <ErrorState title={t("caseModal.loadError")} onRetry={() => refetch()} />
          )}
        </div>
      </Modal>
    </DialogFrame>
  );
}
