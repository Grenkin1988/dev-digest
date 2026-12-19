import { strToU8, zipSync } from "fflate";
import type { CiExportInputBody, CiFile } from "@devdigest/shared";
import { CI_ERROR_CODES, LAST_STEP, REPO_PATTERN, WORKFLOW_PATH, ZIP_FILE_NAME } from "./constants";

export type PostAs = "github_review" | "pr_comment" | "none";
export type InstallAction = "open_pr" | "zip";

export interface WizardState {
  step: number;
  target: "gha";
  /** `opened` and `synchronize` are always on; only `reopened` is optional. */
  triggers: { reopened: boolean };
  postAs: PostAs;
  workflowText: string | null;
  workflowEdited: boolean;
  repo: string;
  installAction: InstallAction;
}

export type WizardAction =
  | { type: "next" }
  | { type: "back" }
  | { type: "setReopened"; value: boolean }
  | { type: "setPostAs"; value: PostAs }
  | { type: "generated"; workflow: string }
  | { type: "editWorkflow"; text: string }
  | { type: "setRepo"; value: string }
  | { type: "setInstallAction"; value: InstallAction };

export function initialWizardState(): WizardState {
  return {
    step: 0,
    target: "gha",
    triggers: { reopened: false },
    postAs: "github_review",
    workflowText: null,
    workflowEdited: false,
    repo: "",
    installAction: "open_pr",
  };
}

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case "next":
      return { ...state, step: Math.min(state.step + 1, LAST_STEP) };
    case "back":
      return { ...state, step: Math.max(state.step - 1, 0) };
    case "setReopened":
      return { ...state, triggers: { reopened: action.value } };
    case "setPostAs":
      return { ...state, postAs: action.value };
    case "generated":
      // A hand-edited workflow is never overwritten by a regeneration.
      return state.workflowEdited ? state : { ...state, workflowText: action.workflow };
    case "editWorkflow":
      return { ...state, workflowText: action.text, workflowEdited: true };
    case "setRepo":
      return { ...state, repo: action.value };
    case "setInstallAction":
      return { ...state, installAction: action.value };
  }
}

/** Request body for the export endpoint. The workflow is sent only once the user edited it. */
export function buildExportBody(state: WizardState, action: "files" | "open_pr"): CiExportInputBody {
  return {
    target: state.target,
    action,
    post_as: state.postAs,
    triggers: state.triggers.reopened ? ["opened", "synchronize", "reopened"] : ["opened", "synchronize"],
    ...(action === "open_pr" ? { repo: state.repo.trim() } : {}),
    ...(state.workflowEdited && state.workflowText !== null ? { workflow: state.workflowText } : {}),
  };
}

export function isValidRepo(repo: string): boolean {
  return REPO_PATTERN.test(repo.trim());
}

/** The generated workflow's text out of a `files` response. */
export function workflowFromFiles(files: readonly CiFile[]): string | null {
  return files.find((f) => f.path === WORKFLOW_PATH)?.contents ?? null;
}

/** `exportWizard.errors.<key>` for a failed export: the stable server code, else `generic`. */
export function errorKey(err: unknown): string {
  const code = typeof err === "object" && err !== null && "code" in err ? (err as { code?: unknown }).code : undefined;
  return (CI_ERROR_CODES as readonly unknown[]).includes(code) ? (code as string) : "generic";
}

/** A zip of the generated files, each under its repository path. */
export function buildZip(files: readonly CiFile[]): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  // `new Uint8Array(...)` re-wraps the bytes in this realm: fflate tells a file from a folder with
  // `instanceof Uint8Array`, which fails for TextEncoder output under jsdom.
  for (const f of files) entries[f.path] = new Uint8Array(strToU8(f.contents));
  return zipSync(entries);
}

/** Hands the zip to the browser as a file download. */
export function downloadZip(bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = ZIP_FILE_NAME;
  a.click();
  URL.revokeObjectURL(url);
}
