import type { EvalRunStatus } from "@devdigest/shared";

/** Message key (under `eval.evalsTab`) of every run status. */
export const RUN_STATUS_KEY: Record<EvalRunStatus, string> = {
  queued: "runStatusQueued",
  running: "runStatusRunning",
  done: "runStatusDone",
  partial: "runStatusPartial",
  failed: "runStatusFailed",
};

/** Toast message key and kind when a run leaves an active state. */
export const FINISH_TOAST: Record<
  "done" | "partial" | "failed",
  { key: string; kind: "success" | "info" | "error" }
> = {
  done: { key: "toastDone", kind: "success" },
  partial: { key: "toastPartial", kind: "info" },
  failed: { key: "toastFailed", kind: "error" },
};
