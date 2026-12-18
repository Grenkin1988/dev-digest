/* eval-case-action — context that lets a screen offer "Turn into eval case" on
   every FindingCard under it without the card knowing about the modal or any
   hook. The screen provides `openEvalCase(finding)`; without a provider the card
   shows no such button. */
"use client";

import React from "react";
import type { FindingRecord } from "@devdigest/shared";

export type OpenEvalCase = (finding: FindingRecord) => void;

const EvalCaseActionContext = React.createContext<OpenEvalCase | null>(null);

export function EvalCaseActionProvider({
  openEvalCase,
  children,
}: {
  openEvalCase: OpenEvalCase;
  children: React.ReactNode;
}) {
  return <EvalCaseActionContext.Provider value={openEvalCase}>{children}</EvalCaseActionContext.Provider>;
}

/** The screen's `openEvalCase`, or `null` when no provider is mounted. */
export function useEvalCaseAction(): OpenEvalCase | null {
  return React.useContext(EvalCaseActionContext);
}
