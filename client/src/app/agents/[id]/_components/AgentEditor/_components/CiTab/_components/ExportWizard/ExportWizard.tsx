/* ExportWizard — "Add to CI" modal: Target → Preview → Configure → Install. All choices live in one
   reducer and survive until the modal unmounts, so a failed install keeps everything the user set.
   File contents, repo names and server messages are untrusted text: plain nodes only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ExportWizardSteps, Modal } from "@devdigest/ui";
import type { Agent, CiFile } from "@devdigest/shared";
import { isGithubUrl } from "@/components/ci-runs-table";
import { useExportCiFiles, useInstallCi } from "@/lib/hooks/ci";
import {
  CI_TARGETS,
  LAST_STEP,
  POST_AS_OPTIONS,
  RUNNER_PATH,
  STEP_KEYS,
  WORKFLOW_PATH,
} from "./constants";
import {
  buildExportBody,
  buildZip,
  downloadZip,
  errorKey,
  initialWizardState,
  isValidRepo,
  wizardReducer,
  workflowFromFiles,
  type WizardAction,
  type WizardState,
} from "./helpers";
import { s } from "./styles";

export function ExportWizard({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const t = useTranslations("ci.exportWizard");
  const [state, dispatch] = React.useReducer(wizardReducer, undefined, initialWizardState);
  const [files, setFiles] = React.useState<CiFile[]>([]);
  const [selected, setSelected] = React.useState<string>(WORKFLOW_PATH);
  const [error, setError] = React.useState<string | null>(null);
  const [prUrl, setPrUrl] = React.useState<string | null | undefined>(undefined);
  const exportFiles = useExportCiFiles();
  const install = useInstallCi();
  const latestRequest = React.useRef(0);

  /** Regenerates the file set for `next` (never replaces a hand-edited workflow). */
  function regenerate(next: WizardState) {
    const id = ++latestRequest.current;
    exportFiles.mutate(
      { agentId: agent.id, body: buildExportBody(next, "files") },
      {
        onSuccess: (data) => {
          if (id !== latestRequest.current) return; // a newer request superseded this one
          setFiles(data.files);
          const wf = workflowFromFiles(data.files);
          if (wf !== null) dispatch({ type: "generated", workflow: wf });
        },
        onError: (e) => setError(errorKey(e)),
      },
    );
  }

  /** Applies a Configure change and regenerates while the workflow is not hand-edited. */
  function configure(action: WizardAction) {
    dispatch(action);
    if (!state.workflowEdited) regenerate(wizardReducer(state, action));
  }

  function goNext() {
    setError(null);
    if (state.step === 0 && !state.workflowEdited) regenerate(state);
    dispatch({ type: "next" });
  }

  function onInstall() {
    setError(null);
    install.mutate(
      { agentId: agent.id, body: buildExportBody(state, "open_pr") },
      { onSuccess: (data) => setPrUrl(data.pr_url), onError: (e) => setError(errorKey(e)) },
    );
  }

  function onZip() {
    setError(null);
    exportFiles.mutate(
      { agentId: agent.id, body: buildExportBody(state, "files") },
      { onSuccess: (data) => downloadZip(buildZip(data.files)), onError: (e) => setError(errorKey(e)) },
    );
  }

  const isZip = state.installAction === "zip";
  const busy = install.isPending || exportFiles.isPending;
  const canInstall = isZip || isValidRepo(state.repo);
  const stepLabels = STEP_KEYS.map((k) => t(`steps.${k}`));

  const footer = (
    <div style={s.footer}>
      <Button kind="secondary" disabled={state.step === 0 || busy} onClick={() => dispatch({ type: "back" })}>
        {t("back")}
      </Button>
      {state.step < LAST_STEP ? (
        <Button kind="primary" onClick={goNext}>
          {t("continue")}
        </Button>
      ) : isZip ? (
        <Button kind="primary" disabled={busy} onClick={onZip}>
          {exportFiles.isPending ? t("zipping") : t("zip")}
        </Button>
      ) : (
        <Button kind="primary" disabled={!canInstall || busy} loading={install.isPending} onClick={onInstall}>
          {install.isPending ? t("installing") : t("install")}
        </Button>
      )}
    </div>
  );

  return (
    <Modal
      width={820}
      title={t("title")}
      subtitle={t("subtitle", { agentName: agent.name })}
      onClose={onClose}
      footer={footer}
    >
      <div style={s.body}>
        <ExportWizardSteps step={state.step} labels={stepLabels} />

        {state.step === 0 && (
          <fieldset style={s.stack}>
            <legend style={s.muted}>{t("steps.target")}</legend>
            {CI_TARGETS.map((target) => (
              <div key={target.key} style={{ ...s.option, ...(target.available ? {} : s.optionDisabled) }}>
                <label style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
                  <input
                    type="radio"
                    name="ci-target"
                    checked={state.target === target.key}
                    disabled={!target.available}
                    aria-disabled={!target.available}
                    onChange={() => undefined}
                  />
                  <span>{t(target.labelKey)}</span>
                  <Badge>{target.available ? t("recommended") : t("comingSoon")}</Badge>
                </label>
                <span style={s.muted}>{t(target.descKey)}</span>
              </div>
            ))}
          </fieldset>
        )}

        {state.step === 1 && (
          <PreviewStep
            files={files}
            workflowText={state.workflowText}
            selected={selected}
            loading={exportFiles.isPending}
            onSelect={setSelected}
            onEdit={(text) => dispatch({ type: "editWorkflow", text })}
          />
        )}

        {state.step === 2 && (
          <>
            <fieldset style={s.stack}>
              <legend style={s.muted}>{t("triggerLabel")}</legend>
              <label style={s.option}>
                <input type="checkbox" checked disabled readOnly />
                <span>{t("triggers.opened")}</span>
              </label>
              <label style={s.option}>
                <input type="checkbox" checked disabled readOnly />
                <span>{t("triggers.synchronize")}</span>
              </label>
              <label style={s.option}>
                <input
                  type="checkbox"
                  checked={state.triggers.reopened}
                  onChange={(e) => configure({ type: "setReopened", value: e.target.checked })}
                />
                <span>{t("triggers.reopened")}</span>
              </label>
            </fieldset>
            <fieldset style={s.stack}>
              <legend style={s.muted}>{t("postResultsLabel")}</legend>
              {POST_AS_OPTIONS.map((o) => (
                <label key={o.value} style={s.option}>
                  <input
                    type="radio"
                    name="ci-post-as"
                    checked={state.postAs === o.value}
                    onChange={() => configure({ type: "setPostAs", value: o.value })}
                  />
                  <span>{t(o.labelKey)}</span>
                </label>
              ))}
            </fieldset>
            <div style={s.muted}>{t("mergeHint")}</div>
          </>
        )}

        {state.step === 3 && (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{t("repoLabel")}</span>
              <input
                type="text"
                aria-label={t("repoLabel")}
                style={s.input}
                value={state.repo}
                placeholder={t("repoPlaceholder")}
                autoComplete="off"
                onChange={(e) => dispatch({ type: "setRepo", value: e.target.value })}
              />
              <span style={s.muted}>{t("repoHint")}</span>
            </div>
            <fieldset style={s.stack}>
              <label style={s.option}>
                <input
                  type="radio"
                  name="ci-install-action"
                  checked={!isZip}
                  onChange={() => dispatch({ type: "setInstallAction", value: "open_pr" })}
                />
                <span>{t("installAction.openPr")}</span>
              </label>
              <label style={s.option}>
                <input
                  type="radio"
                  name="ci-install-action"
                  checked={isZip}
                  onChange={() => dispatch({ type: "setInstallAction", value: "zip" })}
                />
                <span>{t("installAction.zip")}</span>
              </label>
            </fieldset>
            <div style={s.muted}>{t("secretsNote")}</div>
            <div style={s.muted}>{t("scopesNote")}</div>
            {prUrl !== undefined && (
              <div role="status" style={s.success}>
                <strong>{t("successTitle")}</strong>
                {isGithubUrl(prUrl) && (
                  <a href={prUrl} target="_blank" rel="noopener noreferrer" style={s.link}>
                    {t("successLink")}
                  </a>
                )}
              </div>
            )}
          </>
        )}

        {error !== null && (
          <div role="alert" style={s.error}>
            {t(`errors.${error}`)}
          </div>
        )}
      </div>
    </Modal>
  );
}

function PreviewStep({
  files,
  workflowText,
  selected,
  loading,
  onSelect,
  onEdit,
}: {
  files: CiFile[];
  workflowText: string | null;
  selected: string;
  loading: boolean;
  onSelect: (path: string) => void;
  onEdit: (text: string) => void;
}) {
  const t = useTranslations("ci.exportWizard");
  const current = files.find((f) => f.path === selected);
  return (
    <div style={s.preview}>
      <div style={s.fileList} role="group" aria-label={t("filesToCreate")}>
        <div style={s.muted}>{loading ? t("generating") : t("filesToCreate")}</div>
        {files.map((f) => (
          <Button
            key={f.path}
            kind={f.path === selected ? "secondary" : "tertiary"}
            size="sm"
            style={s.fileBtn}
            aria-pressed={f.path === selected}
            onClick={() => onSelect(f.path)}
          >
            {f.path}
          </Button>
        ))}
      </div>
      <div style={s.pane}>
        {current === undefined ? (
          <span style={s.muted}>{t("pickFile")}</span>
        ) : current.path === RUNNER_PATH ? (
          <span style={s.muted}>{t("runnerNote")}</span>
        ) : current.path === WORKFLOW_PATH ? (
          <textarea
            aria-label={t("workflowLabel")}
            style={s.textarea}
            spellCheck={false}
            value={workflowText ?? current.contents}
            onChange={(e) => onEdit(e.target.value)}
          />
        ) : (
          <pre style={s.pre}>{current.contents}</pre>
        )}
      </div>
    </div>
  );
}
