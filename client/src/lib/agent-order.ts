/* agent-order.ts — the one ordering of agents shown to the user (PR Detail picker,
   Configure run): by name, case-insensitive. The server sorts multi-run columns the same way. */

/** A new array sorted by `name` ignoring case; equal names keep their input order. */
export function sortAgentsByName<T extends { name: string }>(agents: readonly T[]): T[] {
  return [...agents].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}
