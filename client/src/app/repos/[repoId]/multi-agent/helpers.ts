/* Helpers shared by the Multi-Agent screens (results views and disagreement block). */
import type { MultiRunColumn } from "@devdigest/shared";

/** The agent's name, or the "Deleted agent" label when the agent no longer exists (AC-26). */
export function columnName(column: Pick<MultiRunColumn, "agent_id" | "agent_name">, deletedLabel: string): string {
  return column.agent_id === null || !column.agent_name ? deletedLabel : column.agent_name;
}

/** `10-14`, or `10` for a single line. */
export function lineRange(start: number, end: number): string {
  return start === end ? String(start) : `${start}-${end}`;
}
