import type { RiskSeverity } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";

/** Length of the short SHA shown in the footer and the stale badge. */
export const SHORT_SHA_LENGTH = 7;

/** Sort rank of a risk severity: high first, then medium, then low. */
export const SEVERITY_RANK = {
  high: 0,
  medium: 1,
  low: 2,
} as const satisfies Record<RiskSeverity, number>;

/** Colours and icon per severity (design tokens). The label is always shown as text too. */
export const SEVERITY_TONE = {
  high: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "AlertTriangle" },
  medium: { color: "var(--warn)", bg: "var(--warn-bg)", icon: "AlertTriangle" },
  low: { color: "var(--info)", bg: "var(--info-bg)", icon: "Info" },
} as const satisfies Record<RiskSeverity, { color: string; bg: string; icon: IconName }>;

/** Error code the server uses for a missing provider key (the message names the fix). */
export const CONFIG_ERROR_CODE = "config_error";

/** Where a missing key is added. */
export const SETTINGS_HREF = "/settings";
