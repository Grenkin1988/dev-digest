/* CaseForm — the editable part of EvalCaseModal. State starts from `initial`
   (the draft or the stored case) and is kept on every failed save. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Checkbox, FormField, Icon, Modal, Tabs, TextInput } from "@devdigest/ui";
import type { EvalCaseDraft } from "@devdigest/shared";
import { useCreateEvalCase, useUpdateEvalCase } from "@/lib/hooks/eval";
import { notify } from "@/lib/toast";
import {
  buildSaveBody,
  canSave,
  fieldErrorsFromApi,
  hasMustNotFlag,
  type CaseFormState,
  type FieldErrors,
  type FieldKey,
} from "../helpers";
import { s } from "../styles";
import { DialogFrame } from "./DialogFrame";
import { OwnerSelect } from "./OwnerSelect";

export type CaseFormMode =
  | { kind: "create"; findingId: string }
  | { kind: "edit"; caseId: string; agentId: string };

interface Notices {
  duplicate: boolean;
  diff: EvalCaseDraft["diff_notice"];
}

type InputTab = "diff" | "meta";

export function CaseForm({
  title,
  initial,
  mode,
  notices,
  onClose,
}: {
  title: string;
  initial: CaseFormState;
  mode: CaseFormMode;
  notices: Notices;
  onClose: () => void;
}) {
  const t = useTranslations("eval");
  const [form, setForm] = React.useState<CaseFormState>(initial);
  const [tab, setTab] = React.useState<InputTab>("diff");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const create = useCreateEvalCase();
  const update = useUpdateEvalCase();
  const busy = create.isPending || update.isPending;
  const set = <K extends keyof CaseFormState>(key: K, value: CaseFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    // An edited field no longer carries the server's verdict on its old value.
    setErrors((e) => (e[key as FieldKey] ? { ...e, [key as FieldKey]: undefined } : e));
  };

  const needsConfirm = mode.kind === "create";
  const showConfirm = needsConfirm && hasMustNotFlag(form.expectation);
  const ownerMissing = form.ownerAgentId === "";

  const onFail = (err: unknown) => {
    // Fields stay as the user left them (AC-13); only the messages change.
    setErrors(fieldErrorsFromApi(err) ?? { form: [err instanceof Error ? err.message : t("caseModal.saveFailed")] });
  };
  const onDone = () => {
    notify.success(t("caseModal.saved"));
    onClose();
  };

  const save = () => {
    const built = buildSaveBody(
      form,
      { sourceFindingId: mode.kind === "create" ? mode.findingId : null },
      {
        nameRequired: t("caseModal.nameRequired"),
        diffRequired: t("caseModal.diffRequired"),
        invalidJson: t("caseModal.invalidJson"),
        notArray: t("caseModal.notArray"),
      },
    );
    if (!built.ok) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    if (mode.kind === "create") {
      create.mutate({ agentId: form.ownerAgentId, body: built.body }, { onSuccess: onDone, onError: onFail });
    } else {
      update.mutate(
        { id: mode.caseId, agentId: mode.agentId, body: built.body },
        { onSuccess: onDone, onError: onFail },
      );
    }
  };

  const err = (key: FieldKey) =>
    errors[key]?.map((m) => (
      <div key={m} role="alert" style={s.error}>
        {m}
      </div>
    ));

  return (
    <DialogFrame onClose={onClose}>
      <Modal
        width={760}
        title={title}
        onClose={onClose}
        footer={
          <div style={s.footer}>
            <Button kind="ghost" onClick={onClose}>
              {t("caseModal.cancel")}
            </Button>
            <Button
              kind="primary"
              loading={busy}
              disabled={!canSave(form, { needsConfirm, busy })}
              onClick={save}
            >
              {busy ? t("caseModal.saving") : t("caseModal.save")}
            </Button>
          </div>
        }
      >
        <div style={s.body}>
          {notices.duplicate && (
            <div style={s.notice}>
              <Icon.AlertTriangle size={15} aria-hidden />
              {t("caseModal.duplicateWarning")}
            </div>
          )}
          {notices.diff && (
            <div style={s.notice}>
              <Icon.AlertTriangle size={15} aria-hidden />
              {notices.diff === "no_patch" ? t("caseModal.noticeNoPatch") : t("caseModal.noticeLinesNotCovered")}
            </div>
          )}

          <FormField label={t("caseModal.name")} required>
            <TextInput
              value={form.name}
              onChange={(v) => set("name", v)}
              aria-label={t("caseModal.name")}
              aria-invalid={!!errors.name}
            />
            {err("name")}
          </FormField>

          {mode.kind === "create" && (
            <FormField label={t("caseModal.ownerAgent")} required>
              <OwnerSelect value={form.ownerAgentId} onChange={(v) => set("ownerAgentId", v)} />
              {ownerMissing && <div style={s.hint}>{t("caseModal.ownerRequired")}</div>}
            </FormField>
          )}

          <FormField label={t("caseModal.input")} required>
            <div style={s.tabs}>
              <Tabs
                tabs={[
                  { key: "diff", label: t("caseModal.tabDiff") },
                  { key: "meta", label: t("caseModal.tabMeta") },
                ]}
                value={tab}
                onChange={(k) => setTab(k as InputTab)}
                pad="0"
              />
            </div>
            {tab === "diff" ? (
              <textarea
                value={form.inputDiff}
                rows={10}
                spellCheck={false}
                aria-label={t("caseModal.diffLabel")}
                aria-invalid={!!errors.input_diff}
                onChange={(e) => set("inputDiff", e.target.value)}
                style={s.textarea(true)}
              />
            ) : (
              <>
                <TextInput
                  value={form.metaTitle}
                  onChange={(v) => set("metaTitle", v)}
                  aria-label={t("caseModal.metaTitleLabel")}
                  placeholder={t("caseModal.metaTitleLabel")}
                />
                <textarea
                  value={form.metaBody}
                  rows={6}
                  aria-label={t("caseModal.metaBodyLabel")}
                  placeholder={t("caseModal.metaBodyLabel")}
                  onChange={(e) => set("metaBody", e.target.value)}
                  style={{ ...s.textarea(false), marginTop: 8 }}
                />
              </>
            )}
            {err("input_diff")}
            {err("input_meta")}
          </FormField>

          <FormField label={t("caseModal.expectation")} hint={t("caseModal.expectationHint")}>
            <textarea
              value={form.expectation}
              rows={8}
              spellCheck={false}
              aria-label={t("caseModal.expectation")}
              aria-invalid={!!errors.expected_output}
              onChange={(e) => set("expectation", e.target.value)}
              style={s.textarea(true)}
            />
            {err("expected_output")}
            {showConfirm && (
              <div style={{ marginTop: 10 }}>
                <Checkbox
                  checked={form.confirmed}
                  onChange={(v) => set("confirmed", v)}
                  label={t("caseModal.confirmMustNot")}
                />
                {!form.confirmed && <div style={s.hint}>{t("caseModal.confirmRequired")}</div>}
              </div>
            )}
          </FormField>

          <FormField label={t("caseModal.notes")}>
            <textarea
              value={form.notes}
              rows={3}
              aria-label={t("caseModal.notes")}
              onChange={(e) => set("notes", e.target.value)}
              style={s.textarea(false)}
            />
            {err("notes")}
          </FormField>

          {errors.form && (
            <div role="alert" style={s.formError}>
              {errors.form.join(" ")}
            </div>
          )}
        </div>
      </Modal>
    </DialogFrame>
  );
}
