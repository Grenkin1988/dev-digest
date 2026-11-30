/**
 * The only reader of `process.env` in this package (plan constraint; onion §5 by analogy).
 * Parsed once at startup by the composition root (`index.ts`).
 */
import { z } from 'zod';

export interface Config {
  /** Base URL of the DevDigest API, without a trailing slash. */
  apiUrl: string;
  /** How long run_agent_on_pr waits for a run before returning status "running". */
  waitMs: number;
  /** Poll interval while waiting. */
  pollMs: number;
}

const WAIT_MS = { default: 120_000, min: 5_000, max: 600_000 } as const;
const POLL_MS = { default: 3_000, min: 500, max: 60_000 } as const;

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

/** Treat empty strings as unset, so `DEVDIGEST_API_URL=` falls back to the default. */
const optionalEnv = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema);

const Env = z.object({
  DEVDIGEST_API_URL: optionalEnv(
    z
      .string()
      .url()
      // zod still runs refine after .url() fails, so never let `new URL` throw here.
      .refine((u) => URL.canParse(u) && ['http:', 'https:'].includes(new URL(u).protocol), {
        message: 'must be an http:// or https:// URL',
      })
      .default('http://127.0.0.1:3001'),
  ),
  DEVDIGEST_MCP_WAIT_MS: optionalEnv(z.coerce.number().int().default(WAIT_MS.default)),
  DEVDIGEST_MCP_POLL_MS: optionalEnv(z.coerce.number().int().default(POLL_MS.default)),
});

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ConfigError(`Invalid devdigest-mcp configuration: ${issues}`);
  }
  const e = parsed.data;
  return {
    apiUrl: e.DEVDIGEST_API_URL.replace(/\/+$/, ''),
    waitMs: clamp(e.DEVDIGEST_MCP_WAIT_MS, WAIT_MS.min, WAIT_MS.max),
    pollMs: clamp(e.DEVDIGEST_MCP_POLL_MS, POLL_MS.min, POLL_MS.max),
  };
}
