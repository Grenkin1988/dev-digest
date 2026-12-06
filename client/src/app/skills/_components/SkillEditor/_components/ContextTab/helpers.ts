import type { AttachedDoc } from "@devdigest/shared";

/** The block a skill's attached docs add to a run: the heading, then one path per line in stored order. */
export function serializeAttached(attached: AttachedDoc[]): string {
  return ["## Project context", ...attached.map((d) => d.path)].join("\n");
}
