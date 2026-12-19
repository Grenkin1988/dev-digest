/* format-duration.ts — run duration for the UI. "No data" is "—", never "0s". */

export const NO_DURATION = "—";

/** 6200 → "6.2s", 65000 → "1m 5s"; null/undefined/NaN → "—". */
export function formatDurationMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return NO_DURATION;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}m ${whole % 60}s`;
}
