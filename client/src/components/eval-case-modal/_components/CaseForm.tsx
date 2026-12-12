/* CaseForm — the editable part of EvalCaseModal. State starts from `initial`
   (the draft, an empty form or the stored case) and is kept on every failed save.
   Save stays disabled, with its reason on screen, while the expectation is not valid
   JSON or an item is not citable in the diff (AC-52). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Checkbox, FormField, Icon, Modal, Tabs, TextInput } from "@devdigest/ui";
import type { EvalCaseDraft, EvalCaseListItem } from "@devdigest/shared";
import {
  isActiveRunConflict,
  useCreateEvalCase,
  useStartEvalRun,
  useUpdateEvalCase,
  type EvalOwner,
} from "@/lib/hooks/eval";
import { notify } from "@/lib/toast";
import {
  buildSaveBody,
  canSave,
  checkExpectation,
  fieldErrorsFromApi,
  hasMustNotFlag,
  insertSkeleton,
  type CaseFormState,
  type ExpectationCheck,
  type FieldErrors,
  type FieldKey,
} from "../helpers";
import { s } from "../styles";
import { DialogFrame } from "./DialogFrame";
import { FilesTab } from "./FilesTab";
import { LastResult } from "./LastResult";
import { OwnerSelect } from "./OwnerSelect";

export type CaseFormMode =
  /** `owner: null` means the user picks the owning agent (a case made from a finding). */
  | { kind: "create"; owner: EvalOwner | null; findingId: string | null; hostAgentId?: string | undefined }
  | { kind: "edit"; caseData: EvalCaseListItem; owner: EvalOwner; hostAgentId?: string | undefined };

interface Notices {
  duplicate: boolean;
  diff: EvalCaseDraft["diff_notice"];
}

type InputTab = "diff" | "files" | "meta";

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
  const [runOnSave, setRunOnSave] = React.useState(false);
  const create = useCreateEvalCase();
  const update = useUpdateEvalCase();
  const start = useStartEvalRun();
  const busy = create.isPending || update.isPending || start.isPending;
  const set = <K extends keyof CaseFormState>(key: K, value: CaseFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    // An edited field no longer carries the server's verdict on its old value.
    setErrors((e) => (e[key as FieldKey] ? { ...e, [key as FieldKey]: undefined } : e));
  };

  // Everything below is derived from the form on every render.
  const owner: EvalOwner | null =
    mode.owner ?? (form.ownerAgentId === "" ? null : { kind: "agent", id: form.ownerAgentId });
  const hostAgentId = mode.hostAgentId;
  const canRun = owner !== null && (owner.kind === "agent" || !!hostAgentId);
  const needsConfirm = mode.kind === "create" && mode.findingId !== null;
  const showConfirm = needsConfirm && hasMustNotFlag(form.expectation);
  const ownerMissing = owner === null;
  const check = checkExpectation(form.expectation, form.inputDiff);
  const skeletonText = insertSkeleton(form.expectation, form.inputDiff);
  const saveAllowed = canSave(form, { needsConfirm, busy });
  const reason = saveReason(check, t);

  const onFail = (err: unknown) => {
    // Fields stay as the user left them (AC-13); only the messages change.
    setErrors(fieldErrorsFromApi(err) ?? { form: [err instanceof Error ? err.message : t("caseModal.saveFailed")] });
  };

  const startRun = (caseId: string, ownerOfCase: EvalOwner, busyMessage: string) =>
    start
      .mutateAsync({ owner: ownerOfCase, caseId, ...(hostAgentId ? { hostAgentId } : {}) })
      .then(() => notify.success(t("caseModal.runStarted")))
      .catch((err: unknown) => {
        if (isActiveRunConflict(err)) notify.toast(busyMessage, "info");
        else notify.error(err instanceof Error ? err.message : t("evalsTab.startFailed"));
      });

  // A saved case with "Run on save" starts a single-case run; a run already in progress
  // (409) leaves the case saved and closes the modal with a toast (AC-69).
  const onSaved = async (caseId: string, ownerOfCase: EvalOwner | null) => {
    notify.success(t("caseModal.saved"));
    if (runOnSave && ownerOfCase && canRun) await startRun(caseId, ownerOfCase, t("caseModal.runInProgressSaved"));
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
      if (!owner) return;
      create.mutate(
        { owner, body: built.body },
        { onSuccess: (dto) => void onSaved(dto.id, owner), onError: onFail },
      );
    } else {
      update.mutate(
        { id: mode.caseData.id, owner: mode.owner, body: built.body },
        { onSuccess: () => void onSaved(mode.caseData.id, mode.owner), onError: onFail },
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
            {!saveAllowed && !busy && reason && (
              <span id="eval-save-reason" style={s.footerSide} role="status">
                {reason}
              </span>
            )}
            <Button kind="ghost" onClick={onClose}>
              {t("caseModal.cancel")}
            </Button>
            <Button
              kind="primary"
              loading={busy}
              disabled={!saveAllowed}
              aria-describedby={!saveAllowed && reason ? "eval-save-reason" : undefined}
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

          {mode.kind === "create" && mode.owner === null && (
            <FormField label={t("caseModal.ownerAgent")} required>
              <OwnerSelect value={form.ownerAgentId} onChange={(v) => set("ownerAgentId", v)} />
              {ownerMissing && <div style={s.hint}>{t("caseModal.ownerRequired")}</div>}
            </FormField>
          )}

          {mode.kind === "edit" && <LastResult owner={mode.owner} item={mode.caseData} />}

          <FormField label={t("caseModal.input")} required>
            <div style={s.tabs}>
              <Tabs
                tabs={[
                  { key: "diff", label: t("caseModal.tabDiff") },
                  { key: "files", label: t("caseModal.tabFiles") },
                  { key: "meta", label: t("caseModal.tabMeta") },
                ]}
                value={tab}
                onChange={(k) => setTab(k as InputTab)}
                pad="0"
              />
            </div>
            {tab === "diff" && (
              <textarea
                value={form.inputDiff}
                rows={10}
                spellCheck={false}
                aria-label={t("caseModal.diffLabel")}
                aria-invalid={!!errors.input_diff}
                onChange={(e) => set("inputDiff", e.target.value)}
                style={s.textarea(true)}
              />
            )}
            {tab === "files" && <FilesTab diff={form.inputDiff} />}
            {tab === "meta" && (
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
            <div style={s.skeletonRow}>
              <Button
                kind="secondary"
                size="sm"
                icon="Plus"
                disabled={skeletonText === null}
                onClick={() => skeletonText !== null && set("expectation", skeletonText)}
              >
                {t("caseModal.skeleton")}
              </Button>
              {skeletonText === null && <span style={s.hint}>{t("caseModal.skeletonDisabled")}</span>}
            </div>
            <textarea
              value={form.expectation}
              rows={8}
              spellCheck={false}
              aria-label={t("caseModal.expectation")}
              aria-invalid={!!errors.expected_output || !check.ok}
              onChange={(e) => set("expectation", e.target.value)}
              style={s.textarea(true)}
            />
            <div style={s.validity(check.ok || check.kind !== "json")} role="status">
              {check.ok || check.kind !== "json"
                ? `✓ ${t("caseModal.expectationValid")}`
                : `✕ ${t("caseModal.expectationInvalid", { reason: check.reason })}`}
            </div>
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

          <div style={s.runRow}>
            <Checkbox checked={runOnSave} onChange={setRunOnSave} label={t("caseModal.runOnSave")} />
            {mode.kind === "edit" && (
              <Button
                kind="secondary"
                size="sm"
                icon="Play"
                loading={start.isPending}
                disabled={!canRun || busy}
                onClick={() => void startRun(mode.caseData.id, mode.owner, t("caseModal.runBusy"))}
              >
                {t("caseModal.runCase")}
              </Button>
            )}
            {owner?.kind === "skill" && !hostAgentId && <span style={s.hint}>{t("caseModal.pickHost")}</span>}
          </div>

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

type Translate = ReturnType<typeof useTranslations>;

/** The reason Save is disabled because of the expectation, as display text; `null` when it is fine. */
function saveReason(check: ExpectationCheck, t: Translate): string | null {
  if (check.ok) return null;
  switch (check.kind) {
    case "json":
      return t("caseModal.expectationInvalid", { reason: check.reason });
    case "not_array":
      return t("caseModal.notArray");
    case "item":
      return t("caseModal.itemInvalid", { n: check.index + 1, message: check.message });
    case "uncitable":
      return check.problem.kind === "file"
        ? t("caseModal.uncitableFile", { n: check.problem.index + 1, file: check.problem.file })
        : t("caseModal.uncitableRange", {
            n: check.problem.index + 1,
            start: check.problem.start,
            end: check.problem.end,
            file: check.problem.file,
          });
  }
}
