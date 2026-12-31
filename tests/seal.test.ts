import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Decrypter, generateX25519Identity, identityToRecipient } from 'age-encryption';
import { expect, test } from 'vitest';
import { badSecret, RECIPIENT, seal, tidy } from '../lib/seal.ts';

const PLACE = { app: 'billing', key: 'BILLING_API_KEY', environment: 'dev' };
const VALUE = 'line 1\nline 2 ${X} "é" 🔑\n';

test('only the server opens it, and it says what it is for', async () => {
  const identity = await generateX25519Identity();
  const recipient = await identityToRecipient(identity);
  expect(recipient).toMatch(RECIPIENT);
  const sealed = await seal(recipient, PLACE, VALUE, 1_800_000_000_999);
  const decrypter = new Decrypter();
  decrypter.addIdentity(identity);
  expect(JSON.parse(await decrypter.decrypt(Uint8Array.from(atob(sealed), (one) => one.charCodeAt(0)), 'text'))).toEqual({ ...PLACE, at: 1_800_000_000, value: VALUE });

  // The same with the program that servers use, where it is installed.
  try { execFileSync('age', ['--version']); } catch { return; }
  const folder = mkdtempSync(join(tmpdir(), 'seal-'));
  try {
    writeFileSync(join(folder, 'key'), identity, { mode: 0o600 });
    expect(JSON.parse(execFileSync('age', ['-d', '-i', join(folder, 'key')], { input: Buffer.from(sealed, 'base64') }).toString()).value).toBe(VALUE);
  } finally { rmSync(folder, { recursive: true }); }
});

test('what someone pasted', () => {
  expect(tidy('  abc \r\n')).toBe('abc');
  expect(tidy('-----BEGIN-----\r\nx\r\n')).toBe('-----BEGIN-----\nx\n');
  expect(badSecret('')).not.toBeNull();
  expect(badSecret('a\\nb')).toContain('line break');
  expect(badSecret('a\u0001b')).not.toBeNull();
  expect(badSecret('x'.repeat(10_001))).toContain('10000');
  expect(badSecret('a\tb\nc 🔑')).toBeNull();
});
