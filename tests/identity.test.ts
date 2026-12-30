import { generateKeyPair, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { confirmAdmin, verifyAdmin, zitadelKeys } from '../lib/identity.ts';
import { ACCESS_TOKEN, CLIENT_ID, PROJECT_ID, startFakeLogin } from '../scripts/fake-login.mjs';

let login: Awaited<ReturnType<typeof startFakeLogin>>;
beforeAll(async () => {
  login = await startFakeLogin();
  vi.stubEnv('OIDC_ISSUER', login.issuer);
  vi.stubEnv('OIDC_CLIENT_ID', CLIENT_ID);
  vi.stubEnv('OIDC_PROJECT_ID', PROJECT_ID);
});
afterAll(() => login.close());

const check = async (claims?: object) => verifyAdmin(`Bearer ${await login.token(claims)}`);
const ROLES = `urn:zitadel:iam:org:project:${PROJECT_ID}:roles`;

test('an admin', async () => {
  expect(await check()).toEqual({ id: 'user-1', email: 'alice@example.test' });
  expect(await check({ [ROLES]: undefined, 'urn:zitadel:iam:org:project:roles': { 'panel:admin': {} } })).toMatchObject({ id: 'user-1' });
  expect(await check({ email_verified: false })).toEqual({ id: 'user-1', email: null });
});

test.each([
  ['another issuer', { iss: 'https://evil.test' }],
  ['meant for another app', { aud: ['other'] }],
  ['asked for by another app', { azp: 'other' }],
  ['asked for by another app, said elsewhere', { azp: undefined, client_id: 'other' }],
  ['asked for by nobody', { azp: undefined }],
  ['expired', { exp: Math.floor(Date.now() / 1000) - 60 }],
  ['without an end', { exp: undefined }],
  ['without a person', { sub: undefined }],
])('a token that is %s is no login', async (_name, claims) => { expect(await check(claims)).toBe('no-login'); });

test('nor is one signed by someone else, or not at all', async () => {
  const other = await generateKeyPair('RS256');
  expect(await verifyAdmin(`Bearer ${await login.token({}, other.privateKey)}`)).toBe('no-login');
  expect(await verifyAdmin(`Bearer ${await login.token({}, new TextEncoder().encode('x'.repeat(32)) as never, 'HS256')}`)).toBe('no-login');
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  expect(await verifyAdmin(`Bearer ${b64({ alg: 'none' })}.${b64({ sub: 'x' })}.`)).toBe('no-login');
  for (const header of [null, '', 'Basic abc', 'Bearer nope']) expect(await verifyAdmin(header)).toBe('no-login');
});

test('signed in, but without the role here', async () => {
  expect(await check({ [ROLES]: undefined })).toBe('no-role');
  expect(await check({ [ROLES]: { 'panel:other': {} } })).toBe('no-role');
  expect(await check({ [ROLES]: undefined, 'urn:zitadel:iam:org:project:999:roles': { 'panel:admin': {} } })).toBe('no-role');
});

test('when Zitadel does not answer nobody gets in, and the log says why', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const token = await login.token();
  vi.stubEnv('OIDC_ISSUER', 'http://127.0.0.1:9');
  expect(await verifyAdmin(`Bearer ${token}`)).toBe('unavailable');
  expect(log).toHaveBeenCalledOnce();
  vi.stubEnv('OIDC_ISSUER', login.issuer);
});

test("Zitadel going down does not end logins: its last keys count for 12 hours", async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const other = await startFakeLogin();
  let now = 0;
  const get = zitadelKeys(other.issuer, () => now, 1);
  const token = await other.token({ exp: Math.floor(Date.now() / 1000) + 99 * 3600 });
  const check = () => jwtVerify(token, get);
  await check();
  other.close();
  await new Promise((r) => setTimeout(r, 10)); // past the 1 ms cache
  for (now of [1_000, 20_000, 11 * 3600_000]) await check();
  now = 13 * 3600_000;
  await expect(check()).rejects.toThrow();
});

describe('before a change, Zitadel is asked again', () => {
  const good = { status: 200, headers: {}, body: { sub: 'user-1', [ROLES]: { 'panel:admin': {} } } as unknown };
  const confirm = async (now: object = {}, access: string | null = ACCESS_TOKEN) => {
    Object.assign(login.person, good, now);
    return confirmAdmin(`Bearer ${await login.token()}`, access);
  };
  test('the role is still there', async () => { expect(await confirm()).toEqual({ id: 'user-1', email: 'alice@example.test' }); });
  test.each([
    ['the role is gone', { body: { sub: 'user-1' } }, 'no-role'],
    ['another role only', { body: { sub: 'user-1', [ROLES]: { 'panel:other': {} } } }, 'no-role'],
    ['the login ended, or the account did', { status: 401 }, 'no-login'],
    ['the token is someone else\'s', { body: { ...(good.body as object), sub: 'user-2' } }, 'no-login'],
    ['an error', { status: 500 }, 'unavailable'],
    ['sent elsewhere', { status: 302, headers: { location: '/oauth/v2/keys' } }, 'unavailable'],
    ['not JSON', { body: '<html>' }, 'unavailable'],
    ['null', { body: 'null' }, 'unavailable'],
  ])('%s', async (_name, now, expected) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    log.mockClear();
    expect(await confirm(now)).toBe(expected);
    expect(log).toHaveBeenCalledTimes(expected === 'unavailable' ? 1 : 0);
    expect(JSON.stringify(log.mock.calls)).not.toContain(ACCESS_TOKEN);
  });
  test('no answer in 5 seconds', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const real = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(50));
    expect(await confirm({ status: 0 })).toBe('unavailable');
    expect(timeout).toHaveBeenCalledWith(5_000);
    timeout.mockRestore();
  });
  test('no access token, or no login', async () => {
    for (const access of [null, '', 'a b', 'wrong']) expect(await confirm({}, access)).toBe('no-login');
    expect(await confirmAdmin(null, ACCESS_TOKEN)).toBe('no-login');
  });
});
