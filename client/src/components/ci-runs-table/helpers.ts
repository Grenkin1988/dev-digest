import { NO_DATA } from "@/lib/format-cost";

const GITHUB_URL_PREFIX = "https://github.com/";

/** True only for an `https://github.com/` url; any other stored run url is untrusted and never linked. */
export function isGithubUrl(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith(GITHUB_URL_PREFIX);
}

/** Run duration: "42s", "2m 5s", or an em dash when unknown. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return NO_DATA;
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  return `${Math.floor(total / 60)}m ${total % 60}s`;
}

/** A run time as "YYYY-MM-DD HH:mm" in the given time zone. */
export function formatRunTime(iso: string | null, timeZone?: string): string {
  if (!iso) return NO_DATA;
  return new Intl.DateTimeFormat("sv-SE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(iso));
}
