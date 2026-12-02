import type { BLAST_DEGRADED_REASONS } from './constants.js';

/** One of the five reasons a blast answer can be degraded. */
export type BlastDegradedReason = (typeof BLAST_DEGRADED_REASONS)[number];

/** Structural subset of `repo-intel` `BlastResult` that the mapping reads. */
export interface BlastInput {
  changedSymbols: { file: string; name: string; kind: string }[];
  callers: { file: string; symbol: string; viaSymbol: string; line: number; rank: number }[];
  /** "METHOD /path" flat union from the facade. */
  impactedEndpoints: string[];
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;
  degraded?: boolean;
  reason?: BlastDegradedReason;
}

/** Structural subset of `repo-intel` `IndexState` that the mapping reads. */
export interface BlastIndexState {
  status: string;
  lastIndexedSha?: string;
  degradedReason?: BlastDegradedReason;
}

export interface BlastStats {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

export interface BlastGrouped {
  changed_symbols: { name: string; file: string; kind: string }[];
  downstream: {
    symbol: string;
    callers: { name: string; file: string; line: number }[];
    endpoints_affected: string[];
    crons_affected: string[];
  }[];
  other_endpoints: string[];
  stats: BlastStats;
}

export interface BlastDegradation {
  degraded: boolean;
  reason: BlastDegradedReason | null;
}
