import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Db } from '../lib/db.ts';
import { listHistory } from '../lib/history.ts';
import { finish, takeNext } from '../lib/operations.ts';
import { requestChange } from '../lib/people.ts';
import { createJoinCode, joinServer, recordReport } from '../lib/servers.ts';
import { ACCESS_TOKEN, CLIENT_ID, PROJECT_ID, ROLES, startFakeLogin } from '../scripts/fake-login.mjs';
import { OPERATIONS } from '../scripts/fake-people.mjs';
import { testDb } from './helpers/db.ts';
import { report } from './helpers/report.ts';

let db: Db;
let login: Awaited<ReturnType<typeof startFakeLogin>>;
let token: string;
vi.mock('../lib/db.ts', async (original) => ({ ...(await original<object>()), getDb: () => db }));
const { POST: people } = await import('../app/api/people/route.ts');
const { GET: changes } = await import('../app/api/changes/[id]/route.ts');

const ANA = { user_id: '11', email: 'ana@example.com' };
const NEW = { email: 'new@example.com', given_name: 'Zoë "Z"', family_name: "D'Amico <b>", roles: [] };
const HERE = { sub: 'user-1', [ROLES]: { 'panel:admin': {} } };
beforeAll(async () => {
  login = await startFakeLogin();
  vi.stubEnv('OIDC_ISSUER', login.issuer);
  vi.stubEnv('OIDC_CLIENT_ID', CLIENT_ID);
  vi.stubEnv('OIDC_PROJECT_ID', PROJECT_ID);
  token = `Bearer ${await login.token()}`;
});
afterAll(() => login.close());
beforeEach(async () => {
  delete (globalThis as { panelQueues?: unknown }).panelQueues;
  db = await testDb();
  Object.assign(login.person, { status: 200, body: HERE });
});

async function server(environment = 'dev', over: object = {}, seen = new Date()) {
  const joined = (await joinServer(db, { code: await createJoinCode(db, { id: 'user-1', email: null }, new Date()), environment, domain: 'example.test' }, new Date()))!;
  await recordReport(db, joined.token, { ...report(), access: 'people', operations: OPERATIONS, ...over }, seen);
  return joined.id;
}
const ask = (id: unknown, op: unknown, args: unknown, typed?: unknown) => requestChange(db, { authorization: token, accessToken: ACCESS_TOKEN }, id, op, args, typed);
const queued = (id: string) => (globalThis as any).panelQueues?.get(id)?.list.length ?? 0;

test('a change by an admin is on its way', async () => {
  const id = await server();
  const asked = await ask(id, 'person.add', NEW) as { id: string };
  expect((await takeNext(id, new AbortController().signal))).toMatchObject({ id: asked.id, args: NEW, actor: 'alice@example.test' });
});

test('the role was taken away since the login: refused, and in the history', async () => {
  const id = await server();
  login.person.body = { sub: 'user-1' } as never;
  expect(await ask(id, 'person.grant', { ...ANA, app: 'n8n', role: 'n8n:access' })).toEqual({ refused: 'no-role' });
  expect(queued(id)).toBe(0);
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'person.grant', target: 'ana@example.com', result: 'no_role', actor: 'alice@example.test' });
});

test('Zitadel does not answer: nothing happens', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const id = await server();
  login.person.status = 500;
  expect(await ask(id, 'person.invite', ANA)).toEqual({ refused: 'unavailable' });
  expect(queued(id)).toBe(0);
});

test('removing someone needs their email', async () => {
  const id = await server();
  for (const typed of [undefined, '', 'ben@example.com', 5, null]) expect(await ask(id, 'person.remove', ANA, typed)).toEqual({ refused: 'typed' });
  expect(queued(id)).toBe(0);
  expect(await ask(id, 'person.remove', ANA, ' ANA@example.com ')).toHaveProperty('id');
});

test('programs: only at "manage", removed only by name, and in the history', async () => {
  const bot = { user_id: '21', name: 'report-bot' };
  const grant = { ...bot, app: 'n8n', role: 'n8n:access' };
  expect(await ask(await server('low'), 'machine.grant', grant)).toEqual({ refused: 'not_allowed' });
  const id = await server('dev', { access: 'manage' });
  expect(await ask(id, 'machine.remove', bot)).toEqual({ refused: 'typed' });
  expect(await ask(id, 'machine.remove', bot, 'other-bot')).toEqual({ refused: 'typed' });
  expect(await ask(id, 'machine.remove', bot, 'report-bot')).toHaveProperty('id');
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'machine.remove', target: 'report-bot' });
  expect(await ask(id, 'machine.grant', grant)).toHaveProperty('id');
  for (const wrong of [{ ...grant, name: 'a b' }, { ...grant, user_id: 'x' }, bot]) expect(await ask(id, 'machine.grant', wrong)).toEqual({ refused: 'bad_request' });
});

test('opening sign-up on prod needs its name; elsewhere, and closing, does not', async () => {
  const [dev, prod] = [await server('dev'), await server('prod')];
  expect(await ask(prod, 'signup.set', { open: true })).toEqual({ refused: 'typed' });
  expect(await ask(prod, 'signup.set', { open: true }, 'dev')).toEqual({ refused: 'typed' });
  expect(await ask(prod, 'signup.set', { open: true }, 'prod')).toHaveProperty('id');
  expect(await ask(prod, 'signup.set', { open: false })).toHaveProperty('id');
  expect(await ask(dev, 'signup.set', { open: true })).toHaveProperty('id');
});

test('a server that can\'t, may not, or is not there', async () => {
  const cases: [string, string][] = [
    [await server('old', { operations: undefined }), 'too_old'],
    [await server('closed', { access: 'view' }), 'not_allowed'],
    [await server('odd', { access: 'everything' }), 'not_allowed'],
    [await server('silent', {}, new Date(Date.now() - 60_000)), 'not_reachable'],
    [crypto.randomUUID(), 'not_reachable'],
  ];
  for (const [id, refused] of cases) {
    expect(await ask(id, 'person.invite', ANA)).toEqual({ refused });
    expect(queued(id)).toBe(0);
  }
});

test.each([
  ['person.add', { ...NEW, email: 'x@y' }], ['person.add', { ...NEW, given_name: 'a\nb' }], ['person.add', { ...NEW, family_name: ' ' }],
  ['person.add', { ...NEW, roles: Array.from({ length: 11 }, () => ({ app: 'a', role: 'r' })) }],
  ['person.remove', { ...ANA, user_id: '../1' }], ['person.grant', ANA], ['signup.set', { open: 'yes' }],
  ['people.list', {}], ['status', {}], ['toString', {}], [5, {}], ['person.remove', null],
])('%s with %j is refused', async (op, args) => {
  const id = await server();
  expect(await ask(id, op, args, 'ana@example.com')).toEqual({ refused: 'bad_request' });
  expect(queued(id)).toBe(0);
});

test('the addresses: nobody without a login or the role', async () => {
  const id = await server();
  const body = JSON.stringify({ server: id, group: 'team', search: '', offset: 0 });
  const noRole = `Bearer ${await login.token({ [ROLES]: undefined })}`;
  for (const [authorization, status] of [['', 401], [noRole, 403]] as const) {
    expect((await people(new Request('http://panel/api/people', { method: 'POST', body, headers: { authorization } }))).status).toBe(status);
    expect((await changes(new Request('http://panel/api/changes/x', { headers: { authorization } }), { params: Promise.resolve({ id }) })).status).toBe(status);
  }
  expect(await requestChange(db, { authorization: null, accessToken: ACCESS_TOKEN }, id, 'person.invite', ANA, undefined)).toEqual({ refused: 'no-login' });
  expect(await requestChange(db, { authorization: noRole, accessToken: ACCESS_TOKEN }, id, 'person.invite', ANA, undefined)).toEqual({ refused: 'no-role' });
});

test('a page of people, and what the apps offer', async () => {
  const id = await server();
  const send = (body: object) => people(new Request('http://panel/api/people', { method: 'POST', body: JSON.stringify(body), headers: { authorization: token } }));
  const get = (over: object = {}) => send({ server: id, group: 'team', search: ' a ', offset: 0, ...over });
  const answer = async (op: string, reply: object) => {
    const message = (await takeNext(id, new AbortController().signal))!;
    expect(message.op).toBe(op);
    await finish(db, id, message.id, reply);
    return message;
  };
  const page = get();
  expect((await answer('people.list', { ok: true, result: { total: 0, people: [] } })).args).toEqual({ group: 'team', search: 'a', offset: 0, limit: 50 });
  const reply = await page;
  expect(reply.headers.get('cache-control')).toBe('no-store');
  expect(await reply.json()).toEqual({ people: [], total: 0 });
  const setup = send({ server: id, setup: true });
  await answer('people.apps', { ok: false, code: 'internal' });
  await answer('signup.get', { ok: true, result: { open: true, switchable: true } });
  expect(await (await setup).json()).toEqual({ apps: null, signup: { open: true, switchable: true } });
  for (const bad of [{ server: 'x' }, { group: 'all' }, { search: 'a\nb' }, { offset: -1 }]) expect((await get(bad)).status).toBe(400);
  const old = await server('old', { operations: undefined });
  expect(await (await get({ server: old })).json()).toEqual({ refused: 'too_old' });
  expect(await (await send({ server: old, setup: true })).json()).toEqual({ refused: 'too_old' });
});

test('how a change went', async () => {
  const id = await server();
  const { id: op } = await ask(id, 'person.invite', ANA) as { id: string };
  const get = (one: string) => changes(new Request('http://panel/', { headers: { authorization: token } }), { params: Promise.resolve({ id: one }) });
  expect(await (await get(op)).json()).toEqual({ state: 'waiting' });
  expect((await get('x')).status).toBe(404);
  expect((await get(crypto.randomUUID())).status).toBe(404);
});

// Next refuses server actions that another site asks for, unless told otherwise.
test('the check of where a change comes from stays on', () => {
  expect(readFileSync('next.config.ts', 'utf8')).not.toMatch(/allowedOrigins|serverActions/);
});
