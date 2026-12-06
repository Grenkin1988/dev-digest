import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/platform/config.js';

const env = (extra: Record<string, string>): NodeJS.ProcessEnv =>
  ({ NODE_ENV: 'test', ...extra }) as NodeJS.ProcessEnv;

describe('project context config (AC-9, AC-58)', () => {
  it('defaults to specs/docs markdown, 8000 tokens and 102400 bytes', () => {
    expect(loadConfig(env({})).projectContext).toEqual({
      searchGlob: '**/{specs,docs}/**/*.md',
      budgetTokens: 8000,
      maxDocBytes: 102_400,
    });
  });

  it('empty strings (as shipped in .env) fall back to the defaults', () => {
    const c = loadConfig(
      env({ PROJECT_CONTEXT_GLOB: '', PROJECT_CONTEXT_BUDGET_TOKENS: '', PROJECT_CONTEXT_MAX_DOC_BYTES: '' }),
    ).projectContext;
    expect(c).toMatchObject({ searchGlob: '**/{specs,docs}/**/*.md', budgetTokens: 8000, maxDocBytes: 102_400 });
  });

  it('env values override and are coerced to numbers', () => {
    expect(
      loadConfig(
        env({
          PROJECT_CONTEXT_GLOB: '**/specs/**/*.md',
          PROJECT_CONTEXT_BUDGET_TOKENS: '1234',
          PROJECT_CONTEXT_MAX_DOC_BYTES: '2048',
        }),
      ).projectContext,
    ).toEqual({ searchGlob: '**/specs/**/*.md', budgetTokens: 1234, maxDocBytes: 2048 });
  });

  it('rejects a non-positive budget', () => {
    expect(() => loadConfig(env({ PROJECT_CONTEXT_BUDGET_TOKENS: '0' }))).toThrow();
  });
});
