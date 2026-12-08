import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface ReviewConfig {
  maxFindings: number;
  ignorePaths: string[];
  severityFloor: 'low' | 'medium' | 'high';
}

export const DEFAULT_CONFIG: ReviewConfig = {
  maxFindings: 20,
  ignorePaths: ['node_modules/**', 'dist/**'],
  severityFloor: 'low',
};

export function mergeConfig(base: ReviewConfig, override: Partial<ReviewConfig>): ReviewConfig {
  return {
    maxFindings: override.maxFindings ?? base.maxFindings,
    ignorePaths: [...new Set([...base.ignorePaths, ...(override.ignorePaths ?? [])])],
    severityFloor: override.severityFloor ?? base.severityFloor,
  };
}

export async function loadReviewConfig(repoDir: string): Promise<ReviewConfig> {
  let fromFile: Partial<ReviewConfig> = {};
  try {
    const text = await readFile(path.join(repoDir, '.devdigest.json'), 'utf8');
    fromFile = JSON.parse(text) as Partial<ReviewConfig>;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error(`Invalid .devdigest.json in ${repoDir}: ${(err as Error).message}`);
    }
  }
  const merged = mergeConfig(DEFAULT_CONFIG, fromFile);
  const envMax = process.env.DEVDIGEST_MAX_FINDINGS;
  if (envMax !== undefined) {
    const n = Number.parseInt(envMax, 10);
    if (Number.isInteger(n) && n > 0) merged.maxFindings = n;
  }
  return merged;
}
