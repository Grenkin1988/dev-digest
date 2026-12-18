/* Evals tab of the agent editor: the shared eval panel for this agent, with metric tiles,
   Compare and Promote (the agent's stored versions can be promoted from a compared run). */
"use client";

import React from "react";
import type { Agent } from "@devdigest/shared";
import { EvalSuitePanel } from "@/components/eval";

export function EvalsTab({ agent }: { agent: Agent }) {
  return (
    <EvalSuitePanel
      owner={{ kind: "agent", id: agent.id }}
      features={{ metrics: true, compare: true }}
      promote={{ agent }}
    />
  );
}
