import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('returns defaults for an empty env', () => {
    expect(loadConfig({})).toEqual({ apiUrl: 'http://127.0.0.1:3001', waitMs: 120_000, pollMs: 3_000 });
  });

  it('reads values and strips trailing slashes', () => {
    expect(
      loadConfig({ DEVDIGEST_API_URL: 'http://localhost:4000//', DEVDIGEST_MCP_WAIT_MS: '30000', DEVDIGEST_MCP_POLL_MS: '1000' }),
    ).toEqual({ apiUrl: 'http://localhost:4000', waitMs: 30_000, pollMs: 1_000 });
  });

  it('clamps wait and poll into their ranges', () => {
    expect(loadConfig({ DEVDIGEST_MCP_WAIT_MS: '1' }).waitMs).toBe(5_000);
    expect(loadConfig({ DEVDIGEST_MCP_WAIT_MS: '99999999' }).waitMs).toBe(600_000);
    expect(loadConfig({ DEVDIGEST_MCP_POLL_MS: '1' }).pollMs).toBe(500);
    expect(loadConfig({ DEVDIGEST_MCP_POLL_MS: '9999999' }).pollMs).toBe(60_000);
  });

  it('treats empty strings as unset', () => {
    expect(loadConfig({ DEVDIGEST_API_URL: '', DEVDIGEST_MCP_WAIT_MS: '  ', DEVDIGEST_MCP_POLL_MS: '' })).toEqual({
      apiUrl: 'http://127.0.0.1:3001',
      waitMs: 120_000,
      pollMs: 3_000,
    });
  });

  it('rejects non-http(s) URLs', () => {
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'file:///x' })).toThrow(ConfigError);
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'file:///x' })).toThrow(/DEVDIGEST_API_URL/);
  });

  it('reports a malformed URL as ConfigError, not a raw TypeError', () => {
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'not a url' })).toThrow(ConfigError);
  });

  it('rejects non-numeric wait', () => {
    expect(() => loadConfig({ DEVDIGEST_MCP_WAIT_MS: 'abc' })).toThrow(ConfigError);
  });
});
