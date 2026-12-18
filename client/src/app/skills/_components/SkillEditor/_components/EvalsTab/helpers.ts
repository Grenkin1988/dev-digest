/* Pure helpers of the skill Evals tab: the default host agent and the host option label. */
import type { Agent, AgentSkillLink } from "@devdigest/shared";

/**
 * The default host of a skill's eval run: the first enabled agent whose skill links include
 * the skill (`null` when there is none or the links have not loaded yet).
 */
export function defaultHostId(
  agents: readonly Pick<Agent, "id" | "enabled">[],
  linksByAgent: Readonly<Record<string, readonly Pick<AgentSkillLink, "skill_id">[] | undefined>>,
  skillId: string,
): string | null {
  const host = agents.find((a) => a.enabled && linksByAgent[a.id]?.some((l) => l.skill_id === skillId));
  return host?.id ?? null;
}

/** Every workspace agent can host a run, a disabled one included; it is marked in the list. */
export function hostOptionLabel(agent: Pick<Agent, "name" | "enabled">, disabledSuffix: string): string {
  return agent.enabled ? agent.name : `${agent.name} ${disabledSuffix}`;
}
