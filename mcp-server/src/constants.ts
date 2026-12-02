/** Static values shared by every ring. No I/O, no env (that lives in config.ts). */

export const SERVER_NAME = 'devdigest';
export const SERVER_VERSION = '0.1.0';

/**
 * Server instructions — loaded into every Claude Code session at startup (tool
 * definitions are deferred), so keep this short. Test limit: 600 chars.
 */
export const INSTRUCTIONS =
  'DevDigest is a local AI pull-request reviewer; its API must be running (./scripts/dev.sh). ' +
  'Call list_agents for valid agent names. Use get_findings to read an existing review (free); ' +
  'use run_agent_on_pr only to start a new review, which calls a paid LLM. ' +
  'repo is "owner/name"; pr is the PR number or its GitHub URL.';

export const SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** Lower index = more severe. */
export const SEVERITY_ORDER: Readonly<Record<Severity, number>> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

export const CONVENTION_STATUSES = ['accepted', 'pending', 'rejected', 'all'] as const;
export type ConventionStatusFilter = (typeof CONVENTION_STATUSES)[number];

export const RESPONSE_FORMATS = ['concise', 'detailed'] as const;
export type ResponseFormat = (typeof RESPONSE_FORMATS)[number];

export const LIMITS = {
  findingsDefault: 20,
  findingsMax: 30,
  /** Detailed findings are ~4x larger; 20 keeps the worst case under the 24k-char budget. */
  findingsDetailedMax: 20,
  titleMax: 120,
  conventionsDefault: 30,
  conventionsMax: 50,
  summaryMax: 400,
  rationaleMax: 400,
  suggestionMax: 200,
  /**
   * get_blast_radius response-size budgets (item counts are the size lever, see
   * INSIGHTS). The stats always cover the whole PR; these only trim the lists.
   * The counts alone don't bound the size: 8 symbols x (6 callers + 4 endpoints
   * + 4 crons) of long entries measured ~10k. `blastCharsMax` is the hard cap:
   * buildBlastResult drops trailing symbols until the result fits.
   */
  blastSymbolsMax: 8,
  blastCallersPerSymbolMax: 6,
  /** Endpoints / crons listed per symbol, and the unattributed endpoints. */
  blastEndpointsMax: 4,
  /** Max chars of one caller entry ("path:line (name)"); longer ones end in "…". */
  blastCallerEntryMax: 160,
  /** Max chars of one endpoint / cron entry; longer ones end in "…". */
  blastTagMax: 80,
  /** Hard cap on the JSON length of the whole get_blast_radius result. */
  blastCharsMax: 8000,
  /** Max chars of an agent description in list_agents; longer ones end in "…". */
  agentDescriptionMax: 200,
  /** get_findings all_runs: max runs listed in `runs[]` (newest first). */
  allRunsMax: 10,
  /** get_findings all_runs: max findings listed per run (concise, sorted like the main list). */
  findingsPerRunMax: 5,
  /**
   * Hard cap on the JSON length of a get_findings result that carries `runs[]`.
   * The counts above don't bound long paths/titles; withAllRuns drops the
   * oldest runs until the whole result fits.
   */
  findingsCharsMax: 24000,
  /** Names listed inside an error message ("available: …"). */
  namesInError: 15,
} as const;

/** Per-request HTTP timeout against the local API. */
export const REQUEST_TIMEOUT_MS = 15_000;

/** Web UI, named in error hints. */
export const WEB_UI_URL = 'http://localhost:3000';
