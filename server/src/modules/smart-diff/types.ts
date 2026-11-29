/**
 * Domain shapes for the smart-diff module. Structural, so the pure helpers stay
 * independent of other modules' DTOs and of the application-ring `deps.ts`.
 */

/** A changed file as the smart-diff needs it (structural: `PrFile` satisfies it). */
export interface SmartDiffPullFile {
  path: string;
  additions: number;
  deletions: number;
}

/** A finding as the smart-diff needs it (structural: `ReviewDtoFinding` satisfies it). */
export interface SmartDiffFinding {
  file: string;
  start_line: number;
  dismissed_at: string | null;
}

/** A review as the smart-diff needs it (structural: `ReviewDto` satisfies it). */
export interface SmartDiffReview {
  id: string;
  agent_id: string | null;
  agent_name?: string | null;
  kind: 'summary' | 'review';
  created_at: string;
  findings: SmartDiffFinding[];
}
