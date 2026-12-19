/* Multi-Agent Review route — /repos/:repoId/multi-agent. Routing only: the screen is MultiAgentView. */
"use client";

import { useParams } from "next/navigation";
import { MultiAgentView } from "./_components/MultiAgentView";

export default function MultiAgentPage() {
  const { repoId } = useParams<{ repoId: string }>();
  return <MultiAgentView repoId={repoId} />;
}
