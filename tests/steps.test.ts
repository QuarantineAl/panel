// Email, backups and what was set aside: the rules, and the panel's side.
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Db } from '../lib/db.ts';
import { newestChange, requestComponent } from '../lib/components.ts';
import { finishConnect, finishInstall, startConnect } from '../lib/github.ts';
import { listHistory } from '../lib/history.ts';
import { mailProblems, mailValues, type Mail } from '../lib/mail.ts';
import { finish, takeNext } from '../lib/operations.ts';
import { requestChange } from '../lib/people.ts';
import { createJoinCode, joinServer, recordReport } from '../lib/servers.ts';
import { firstSetup, setAside, type FirstSetup } from '../lib/setup.ts';
import { storageAddress } from '../lib/storage.ts';
import { startFakeGitHub } from '../scripts/fake-github.mjs';
import { ACCESS_TOKEN, CLIENT_ID, PROJECT_ID, ROLES, startFakeLogin } from '../scripts/fake-login.mjs';
import { testDb } from './helpers/db.ts';
import { component, report } from './helpers/report.ts';

const MAIL: Mail = { host: 'smtp.example.com', port: '587', user: 'mailer', from: 'hello@example.com', name: 'QualiSoft' };

test('a mail server, as the server takes it', () => {
  expect(mailProblems(MAIL)).toEqual({});
  expect(mailValues(MAIL)).toEqual({ ZITADEL_SMTP_HOST: 'smtp.example.com', ZITADEL_SMTP_PORT: '587', ZITADEL_SMTP_USER: 'mailer', ZITADEL_SMTP_FROM: 'hello@example.com', ZITADEL_SMTP_NAME: 'QualiSoft' });
});
test.each<[keyof Mail, string]>([['host', 'https://smtp.example.com'], ['host', 'smtp.example.com:587'], ['host', ''], ['port', '0'], ['port', '65536'], ['port', '5e2'], ['user', 'a b'], ['from', 'hello'], ['name', ''], ['name', 'Quali"Soft'], ['name', "Ana's"]])('not a mail server: %s %s', (field, value) => {
  expect(Object.keys(mailProblems({ ...MAIL, [field]: value }))).toEqual([field]);
});

test.each([
  [{ kind: 'rest', address: 'https://backup.example.com:8000/dev', user: '', password: '' }, 'rest:https://backup.example.com:8000/dev'],
  [{ kind: 'rest', address: ' https://backup.example.com/ ', user: 'alice', password: "p$s:w/o@r'd" }, 'rest:https://alice:p%24s%3Aw%2Fo%40r%27d@backup.example.com/'],
  [{ kind: 'rest', address: 'rest:https://backup.example.com/dev', user: '', password: '' }, 'rest:https://backup.example.com/dev'],
  [{ kind: 'sftp', address: '10.0.0.1', user: 'backup', folder: '/srv/backups/dev' }, 'sftp:backup@10.0.0.1:/srv/backups/dev'],
] as const)('a storage: %o', (typed, address) => { expect(storageAddress(typed)).toBe(address); });
test.each([
  { kind: 'rest', address: '', user: '', password: '' }, { kind: 'rest', address: 'backup.example.com', user: '', password: '' }, { kind: 'rest', address: '/srv/backups', user: '', password: '' },
  { kind: 'rest', address: 'https://backup.example.com', user: '', password: 'x' }, { kind: 'rest', address: 'https://a:b@backup.example.com', user: 'c', password: 'd' },
  { kind: 'sftp', address: '-oProxyCommand=id', user: 'a', folder: '/x' }, { kind: 'sftp', address: '10.0.0.1', user: '-a', folder: '/x' }, { kind: 'sftp', address: '10.0.0.1', user: 'a', folder: '' },
] as const)('not a storage: %o', (typed) => { expect(storageAddress(typed)).toBeNull(); });

// --- with a server ------------------------------------------------------------
const ANA = { id: 'user-1', email: 'ana@example.com' };
const SETUP = { fresh: true, git: 'saved', app: 'server-dev', repository: 'QualiSoft/platform', email: false, backup: { state: 'off', last: '', public_key: '' }, job: null, recipient: `age1${'q'.repeat(58)}` };
const OPS = ['status', 'deploy.pending', 'setup.get', 'github.create', 'github.connect', 'smtp.test', 'backup.set'];
let db: Db;
let login: Awaited<ReturnType<typeof startFakeLogin>>;
let github: Awaited<ReturnType<typeof startFakeGitHub>>;
let token: string;
beforeAll(async () => {
  login = await startFakeLogin();
  for (const [name, value] of Object.entries({ OIDC_ISSUER: login.issuer, OIDC_CLIENT_ID: CLIENT_ID, OIDC_PROJECT_ID: PROJECT_ID, PANEL_URL: 'https://panel.example.test', PANEL_ENCRYPTION_KEY: 'k'.repeat(32) })) vi.stubEnv(name, value);
  token = `Bearer ${await login.token()}`;
});
afterAll(() => login.close());
beforeEach(async () => {
  github = await startFakeGitHub();
  vi.stubEnv('GITHUB_API', github.url);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const name of ['panelGitHub', 'panelRuns', 'panelQueues']) delete (globalThis as any)[name];
  Object.assign(login.person, { status: 200, body: { sub: 'user-1', [ROLES]: { 'panel:admin': {} } } });
  db = await testDb();
  return () => github.close();
});
const asking = () => ({ authorization: token, accessToken: ACCESS_TOKEN });
async function server(over: object = {}, environment = 'dev') {
  const joined = (await joinServer(db, { code: await createJoinCode(db, ANA, new Date()), environment, domain: 'example.test' }, new Date()))!;
  await recordReport(db, joined.token, { ...report(), access: 'manage', operations: OPS, components: [...report().components, component([], { name: 'zitadel', title: 'Zitadel', always_on: true, lock: 'always' })], ...over }, new Date());
  return joined.id;
}
function serve(id: string, replies: Record<string, object>) {
  const asked: any[] = [];
  const end = new AbortController();
  void (async () => {
    while (!end.signal.aborted) {
      const message = await takeNext(id, end.signal);
      if (!message) continue;
      asked.push(message);
      await finish(db, id, message.id, replies[message.op] ?? { ok: false, code: 'internal' });
    }
  })();
  return { asked, stop: () => end.abort() };
}
const connectPanel = async () => {
  await finishConnect(db, ANA, 'good-code', new URL((await startConnect(db, ANA, 'QualiSoft')).action).searchParams.get('state')!);
  expect(await finishInstall(db, ANA)).toBeNull();
};
const SEALED = 'c2VhbGVkLXBhc3N3b3Jk';
const email = (over: object = {}) => ({ action: 'email', app: 'zitadel', version: '', expect: '', data: { values: mailValues(MAIL), sealed: SEALED }, ...over });

test('email goes through git; the panel keeps the address, and not even the sealed password', async () => {
  const id = await server();
  await connectPanel();
  expect(await requestComponent(db, asking(), id, email(), undefined)).toHaveProperty('id');
  const [run] = github.world.runs.values() as any;
  expect(run.inputs).toMatchObject({ environment: 'dev', action: 'email', app: 'zitadel', version: '' });
  expect(JSON.parse(run.inputs.data)).toEqual({ values: mailValues(MAIL), sealed: SEALED });
  for (const table of ['audit_log', 'component_changes']) expect(JSON.stringify(await db.query(`SELECT * FROM ${table}`))).not.toContain(SEALED);
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'component.email', detail: { host: 'smtp.example.com' } });
  const agent = serve(id, { 'setup.get': { ok: true, result: SETUP } });
  await vi.waitFor(async () => {
    for (const seen of (globalThis as any).panelRuns?.values() ?? []) seen.at = 1;
    expect((await newestChange(db, id))!.result).toBe('done');
  }, { timeout: 4_000, interval: 20 });
  expect(await firstSetup(db, id)).toMatchObject({ mail: { action: 'email', result: 'done', undo: null }, save: null });
  agent.stop();
});

test.each([
  ['bad_version', email({ app: 'postgres' })], ['bad_version', email({ data: { values: { ...mailValues(MAIL), ZITADEL_MASTERKEY: 'x' }, sealed: SEALED } })],
  ['bad_version', email({ data: { values: { ...mailValues(MAIL), ZITADEL_SMTP_PORT: '0' }, sealed: SEALED } })], ['bad_version', email({ data: { values: mailValues(MAIL) } })],
])('no email: %s', async (refused, asked) => {
  const id = await server();
  await connectPanel();
  expect(await requestComponent(db, asking(), id, asked, undefined)).toEqual({ refused });
  expect(github.world.runs.size).toBe(0);
});
test('email: an older server, and prod without its name', async () => {
  await connectPanel();
  expect(await requestComponent(db, asking(), await server({ operations: ['deploy.pending'] }), email(), undefined)).toEqual({ refused: 'steps_too_old' });
  const prod = await server({}, 'prod');
  expect(await requestComponent(db, asking(), prod, email(), undefined)).toEqual({ refused: 'typed' });
  expect(await requestComponent(db, asking(), prod, email(), 'prod')).toEqual({ refused: 'bad_request' }); // has not seen what comes along
});

test('a test message goes to the admin who asks, whatever the browser says', async () => {
  const id = await server();
  const agent = serve(id, { 'smtp.test': { ok: false, code: 'mail_login' } });
  expect(await requestChange(db, asking(), id, 'smtp.test', { email: 'someone@else.example' }, undefined)).toHaveProperty('id');
  await vi.waitFor(async () => expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'smtp.test', result: 'mail_login' }));
  expect(agent.asked[0].args).toEqual({ email: 'alice@example.test' });
  expect(await requestChange(db, asking(), await server({ access: 'people' }, 'two'), 'smtp.test', {}, undefined)).toEqual({ refused: 'not_allowed' });
  agent.stop();
});

test('the address of the storage is passed on sealed, and kept nowhere', async () => {
  const id = await server();
  const agent = serve(id, { 'backup.set': { ok: true, result: { job: 'backup.set' } } });
  expect(await requestChange(db, asking(), id, 'backup.set', { sealed: SEALED }, undefined)).toHaveProperty('id');
  await vi.waitFor(async () => expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'backup.set', result: 'done' }));
  expect(agent.asked[0].args).toEqual({ sealed: SEALED });
  expect(JSON.stringify(await db.query('SELECT * FROM audit_log'))).not.toContain(SEALED);
  expect(await requestChange(db, asking(), id, 'backup.set', { sealed: 'rest:https://a:b@c' }, undefined)).toEqual({ refused: 'bad_request' });
  expect(await requestChange(db, asking(), await server({ access: 'people' }, 'two'), 'backup.set', {}, undefined)).toEqual({ refused: 'not_allowed' });
  agent.stop();
});

test('set aside, and taken up again; GitHub can not be', async () => {
  const id = await server();
  const agent = serve(id, { 'setup.get': { ok: true, result: SETUP } });
  const aside = async () => ((await firstSetup(db, id)) as FirstSetup).aside;
  expect(await aside()).toEqual([]);
  expect(await setAside(db, asking(), id, 'backups', true)).toEqual({});
  expect(await setAside(db, asking(), id, 'backups', true)).toEqual({}); // twice is fine
  expect(await setAside(db, asking(), id, 'email', true)).toEqual({});
  expect(await aside()).toEqual(['backups', 'email']);
  expect((await db.query('SELECT set_aside_by FROM setup_steps'))[0]).toEqual({ set_aside_by: 'user-1' });
  expect(await setAside(db, asking(), id, 'backups', false)).toEqual({});
  expect(await aside()).toEqual(['email']);
  expect(await setAside(db, asking(), id, 'github', true)).toEqual({ refused: 'bad_request' });
  Object.assign(login.person, { body: { sub: 'user-1', [ROLES]: {} } });
  expect(await setAside(db, asking(), id, 'apps', true)).toEqual({ refused: 'no-role' });
  agent.stop();
});

test('a restart: only at the level manage, and on prod with the name of the app', async () => {
  const ops = [...OPS, 'app.restart'];
  const id = await server({ operations: ops, components: [component([], { name: 'shop', title: 'The Shop' })] });
  const agent = serve(id, { 'app.restart': { ok: true, result: {} } });
  expect(await requestChange(db, asking(), id, 'app.restart', { app: 'shop' }, undefined)).toHaveProperty('id');
  await vi.waitFor(async () => expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'app.restart', result: 'done', detail: { app: 'The Shop' } }));
  agent.stop();
  expect(agent.asked[0]).toMatchObject({ op: 'app.restart', args: { app: 'shop' } });
  expect(await requestChange(db, asking(), id, 'app.restart', { app: '../x' }, undefined)).toEqual({ refused: 'bad_request' });
  expect(await requestChange(db, asking(), await server({ operations: ops, access: 'people' }, 'two'), 'app.restart', { app: 'shop' }, undefined)).toEqual({ refused: 'not_allowed' });
  const prod = await server({ operations: ops }, 'prod');
  expect(await requestChange(db, asking(), prod, 'app.restart', { app: 'shop' }, 'prod')).toEqual({ refused: 'typed' });
  expect(await requestChange(db, asking(), prod, 'app.restart', { app: 'shop' }, 'shop')).toHaveProperty('id');
});
