/* /eval/[agentId] route — routing only: the screen is AgentDashboardView (range in ?days). */
"use client";

import { useParams } from "next/navigation";
import { AgentDashboardView } from "./_components/AgentDashboardView";

export default function AgentEvalDashboardPage() {
  const { agentId } = useParams<{ agentId: string }>();
  return <AgentDashboardView agentId={agentId} />;
}
