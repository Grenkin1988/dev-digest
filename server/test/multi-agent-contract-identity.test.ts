import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SPEC-05: the three contract files touched by the multi-agent feature are
 * byte-identical in the server and client `vendor/shared` copies. Only these
 * files are compared (other vendor files already differ between the copies).
 */
const FILES = ['platform.ts', 'review-api.ts', 'observability.ts'];
const SERVER = resolve(__dirname, '../src/vendor/shared/contracts');
const CLIENT = resolve(__dirname, '../../client/src/vendor/shared/contracts');

describe('multi-agent contract copies (SPEC-05)', () => {
  it.each(FILES)('server and client %s are byte-identical', (file) => {
    // A drift would make the client parse responses with another schema than the server sends.
    expect(readFileSync(resolve(CLIENT, file)).equals(readFileSync(resolve(SERVER, file)))).toBe(true);
  });
});
