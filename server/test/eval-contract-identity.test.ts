import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * AC-38: the dedicated eval contract is byte-identical in the server and client
 * `vendor/shared` copies. Only this one file is compared.
 */
const SERVER = resolve(__dirname, '../src/vendor/shared/contracts/eval.ts');
const CLIENT = resolve(__dirname, '../../client/src/vendor/shared/contracts/eval.ts');

describe('eval contract copies (AC-38)', () => {
  it('server and client eval.ts are byte-identical', () => {
    // A drift between the two copies would make the client parse responses with another schema.
    expect(readFileSync(CLIENT).equals(readFileSync(SERVER))).toBe(true);
  });
});
