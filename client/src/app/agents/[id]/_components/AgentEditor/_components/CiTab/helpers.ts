/** True when the agent has moved past the version that was exported to CI (never flags a newer export). */
export function isOutdated(exportedVersion: number, agentVersion: number): boolean {
  return exportedVersion < agentVersion;
}
