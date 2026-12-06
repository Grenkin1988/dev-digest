/** `path` with each `updates` key set to its value (or removed when null) in the given query string. */
export function withParams(
  path: string,
  query: string,
  updates: Record<string, string | null>,
): string {
  const sp = new URLSearchParams(query);
  for (const [key, value] of Object.entries(updates)) {
    if (value == null) sp.delete(key);
    else sp.set(key, value);
  }
  const qs = sp.toString();
  return qs ? `${path}?${qs}` : path;
}

/** `path` with `key` set to `value` (or removed when null) in the given query string. */
export function withParam(path: string, query: string, key: string, value: string | null): string {
  return withParams(path, query, { [key]: value });
}

/** The Files changed deep-link target carried by `?file` and `?line`. */
export interface DiffTarget {
  file: string;
  /** A positive integer, or null when `line` is absent or malformed. */
  line: number | null;
}

/** Reads `?file` / `?line`; null without a non-empty `file`. A bad `line` is dropped, not an error. */
export function parseDiffTarget(search: string): DiffTarget | null {
  const sp = new URLSearchParams(search);
  const file = sp.get("file");
  if (!file) return null;
  const raw = sp.get("line");
  const n = raw !== null && /^\d+$/.test(raw) ? Number(raw) : NaN;
  return { file, line: Number.isSafeInteger(n) && n > 0 ? n : null };
}
