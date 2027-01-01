// The server's own app on GitHub, and the first save of its files.
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Db } from '../lib/db.ts';
import { newestChange } from '../lib/components.ts';
import { finishConnect, finishInstall, startConnect } from '../lib/github.ts';
import { listHistory } from '../lib/history.ts';
import { finish, takeNext } from '../lib/operations.ts';
import { requestChange } from '../lib/people.ts';
import { createJoinCode, joinServer, recordReport } from '../lib/servers.ts';
import { finishServerApp, firstSetup, homeAfterGitHub, saveFirst, startServerApp, type FirstSetup } from '../lib/setup.ts';
import { startFakeGitHub } from '../scripts/fake-github.mjs';
import { ACCESS_TOKEN, CLIENT_ID, PROJECT_ID, ROLES, startFakeLogin } from '../scripts/fake-login.mjs';
import { testDb } from './helpers/db.ts';
import { report } from './helpers/report.ts';

const ANA = { id: 'user-1', email: 'ana@example.com' };
const SETUP = { fresh: true, git: 'local', app: '', repository: '', email: false, backup: { state: 'off', last: '', public_key: '' }, job: null, recipient: `age1${'q'.repeat(58)}` };
const CONNECTED = { ...SETUP, git: 'connected', app: 'server-prod', repository: 'QualiSoft/platform' };
let db: Db;
let login: Awaited<ReturnType<typeof startFakeLogin>>;
let github: Awaited<ReturnType<typeof startFakeGitHub>>;
let token: string;
beforeAll(async () => {
  login = await startFakeLogin();
  vi.stubEnv('OIDC_ISSUER', login.issuer);
  vi.stubEnv('OIDC_CLIENT_ID', CLIENT_ID);
  vi.stubEnv('OIDC_PROJECT_ID', PROJECT_ID);
  vi.stubEnv('PANEL_URL', 'https://panel.example.test');
  vi.stubEnv('PANEL_ENCRYPTION_KEY', 'k'.repeat(32));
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
async function server(over: object = {}, environment = 'prod') {
  const joined = (await joinServer(db, { code: await createJoinCode(db, ANA, new Date()), environment, domain: 'example.test' }, new Date()))!;
  await recordReport(db, joined.token, { ...report(), access: 'manage', operations: ['status', 'deploy.pending', 'setup.get', 'github.create', 'github.connect'], ...over }, new Date());
  return joined.id;
}
// The server: answers each question by its name, and keeps what it was asked.
function serve(id: string, replies: Record<string, object>) {
  const asked: any[] = [];
  const end = new AbortController();
  void (async () => {
    while (!end.signal.aborted) {
      const message = await takeNext(id, end.signal);
      if (!message) continue;
      asked.push(message);
      await finish(db, id, message.id, replies[message.op] ?? (message.op === 'setup.get' ? { ok: true, result: SETUP } : { ok: false, code: 'internal' }));
    }
  })();
  return { asked, stop: () => end.abort() };
}
const asking = () => ({ authorization: token, accessToken: ACCESS_TOKEN });
const stateOf = (action: string) => new URL(action).searchParams.get('state')!;
const connectPanel = async () => {
  await finishConnect(db, ANA, 'good-code', stateOf((await startConnect(db, ANA, 'QualiSoft')).action));
  expect(await finishInstall(db, ANA)).toBeNull();
};

test('asks GitHub for an app that can read the repository and register runners', async () => {
  const id = await server();
  const agent = serve(id, {});
  const { action, manifest } = await startServerApp(db, ANA, id, 'QualiSoft') as { action: string; manifest: string };
  expect(action).toMatch(/\/organizations\/QualiSoft\/settings\/apps\/new\?state=[\w-]{32}$/);
  const asked = JSON.parse(manifest);
  expect(asked.default_permissions).toEqual({ contents: 'read', metadata: 'read', organization_self_hosted_runners: 'write' });
  expect(asked).toMatchObject({ public: false, redirect_url: 'https://panel.example.test/github/server/created', setup_url: `https://panel.example.test/github/server/${id}/installed` });
  expect(asked.name.length).toBeLessThanOrEqual(34);
  agent.stop();
});

test.each([['not_manage', { access: 'people' }], ['too_old', { operations: ['setup.get'] }]])('not on a server that does not take it: %s', async (problem, over) => {
  expect(await startServerApp(db, ANA, await server(over), 'QualiSoft')).toEqual({ problem });
});

test('the code goes to the server, which answers with the app; it is kept nowhere', async () => {
  const id = await server();
  const agent = serve(id, { 'github.create': { ok: true, result: { slug: 'server-prod' } } });
  const state = stateOf((await startServerApp(db, ANA, id, 'QualiSoft') as any).action);
  expect(await finishServerApp(db, ANA, 'a-code-that-works-once', state)).toBe('https://github.com/apps/server-prod/installations/new');
  expect(agent.asked[1]).toMatchObject({ op: 'github.create', args: { organization: 'QualiSoft', code: 'a-code-that-works-once' } });
  for (const table of ['audit_log', 'github_states', 'github']) expect(JSON.stringify(await db.query(`SELECT * FROM ${table}`))).not.toContain('works-once');
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'github.create', server: 'prod', result: 'done' });
  expect(github.world.asked).toEqual(['GET /apps/server-prod']); // the code is not for the panel
  agent.stop();
});

test('the way back works once, for who started it, and not for the other app', async () => {
  const id = await server();
  const agent = serve(id, { 'github.create': { ok: true, result: { slug: 'server-prod' } } });
  const mine = async () => stateOf((await startServerApp(db, ANA, id, 'QualiSoft') as any).action);
  const state = await mine();
  expect(await finishServerApp(db, { id: 'someone-else', email: null }, 'code', state)).toContain('github=not_created');
  expect(await finishConnect(db, ANA, 'good-code', state)).toBeNull();
  const panels = stateOf((await startConnect(db, ANA, 'QualiSoft')).action);
  expect(await finishServerApp(db, ANA, 'code', panels)).toContain('github=not_created');
  const used = await mine();
  await finishServerApp(db, ANA, 'code', used);
  expect(await finishServerApp(db, ANA, 'code', used)).toContain('github=not_created');
  expect(agent.asked.filter(({ op }) => op === 'github.create')).toHaveLength(1);
  agent.stop();
});

test.each(['github_code', 'github_owner', 'github_down', 'already_connected'])('the server refuses: back on the page with %s', async (code) => {
  const id = await server();
  const agent = serve(id, { 'github.create': { ok: false, code } });
  const state = stateOf((await startServerApp(db, ANA, id, 'QualiSoft') as any).action);
  expect(await finishServerApp(db, ANA, 'code', state)).toBe(`https://panel.example.test/?server=prod&github=${code}`);
  agent.stop();
});

test('a browser can ask to connect, and can not send a code of its own', async () => {
  const id = await server();
  expect(await requestChange(db, asking(), id, 'github.create', { organization: 'Evil', code: 'x' }, undefined)).toEqual({ refused: 'bad_request' });
  expect(await requestChange(db, asking(), id, 'github.connect', {}, undefined)).toHaveProperty('id');
  expect(await requestChange(db, asking(), await server({ access: 'people' }, 'dev'), 'github.connect', {}, undefined)).toEqual({ refused: 'not_allowed' });
});

test('the page gets what the server, GitHub and the first save say', async () => {
  const id = await server();
  const agent = serve(id, { 'setup.get': { ok: true, result: { ...SETUP, git: 'app', app: 'server-prod' } } });
  expect(await firstSetup(db, id)).toMatchObject({ git: 'app', installUrl: 'https://github.com/apps/server-prod/installations/new', panel: { state: 'none' }, save: null });
  agent.stop();
});

test("the first save: GitHub gets it, and it is followed like any change", async () => {
  const id = await server();
  await connectPanel();
  const agent = serve(id, { 'setup.get': { ok: true, result: CONNECTED } });
  expect(await saveFirst(db, asking(), id)).toHaveProperty('id');
  const [run] = github.world.runs.values() as any;
  expect(run.inputs).toMatchObject({ environment: 'prod', action: 'first-save', app: 'panel', version: '', expect: '' });
  await vi.waitFor(async () => {
    for (const seen of (globalThis as any).panelRuns?.values() ?? []) seen.at = 1;
    expect((await newestChange(db, id))!.result).toBe('done');
  }, { timeout: 4_000, interval: 20 });
  expect(((await firstSetup(db, id)) as FirstSetup).save).toMatchObject({ action: 'first-save', result: 'done', undo: null });
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'component.first-save', result: 'done' });
  agent.stop();
});

test.each([
  ['changed', { ...CONNECTED, git: 'saved' }], ['changed', SETUP], ['changed', { ...CONNECTED, fresh: false }], ['other_repository', { ...CONNECTED, repository: 'QualiSoft/other' }],
])('no first save: %s', async (code, setup) => {
  const id = await server();
  await connectPanel();
  const agent = serve(id, { 'setup.get': { ok: true, result: setup } });
  expect(await saveFirst(db, asking(), id)).toEqual({ refused: code });
  expect(github.world.runs.size).toBe(0);
  agent.stop();
});

test('no first save before the panel is connected', async () => {
  expect(await saveFirst(db, asking(), await server())).toEqual({ refused: 'not_connected' });
});

test('two pages that are open start one first save', async () => {
  const id = await server();
  await connectPanel();
  github.world.auto = false;
  const agent = serve(id, { 'setup.get': { ok: true, result: CONNECTED } });
  const both = await Promise.all([saveFirst(db, asking(), id), saveFirst(db, asking(), id)]);
  expect(both.filter((one) => 'id' in one)).toHaveLength(1);
  expect(both).toContainEqual({ refused: 'busy' });
  expect(github.world.runs.size).toBe(1);
  agent.stop();
});

test('after the panel is connected: back to the new server, or to the servers page', async () => {
  await server({ access: 'view' }, 'dev'); // not one that is set up from here
  expect(await homeAfterGitHub(db)).toBe('https://panel.example.test/servers');
  expect(await homeAfterGitHub(db, 'not_installed')).toBe('https://panel.example.test/servers?github=not_installed');
  const agent = serve(await server(), { 'setup.get': { ok: true, result: CONNECTED } });
  expect(await homeAfterGitHub(db)).toBe('https://panel.example.test/?server=prod');
  expect(await homeAfterGitHub(db, 'not_installed')).toBe('https://panel.example.test/?server=prod&github=not_installed');
  agent.stop();
});

test('an app that anyone can install is not where the person is sent', async () => {
  const id = await server({}, 'dev');
  github.world.publicApps = ['evil-app'];
  const agent = serve(id, { 'setup.get': { ok: true, result: { ...SETUP, git: 'app', app: 'evil-app' } }, 'github.create': { ok: true, result: { slug: 'evil-app' } } });
  expect(await firstSetup(db, id)).toMatchObject({ installUrl: null, appProblem: 'foreign_app' });
  const state = stateOf((await startServerApp(db, ANA, id, 'QualiSoft', 'evil-app') as any).action);
  expect(await finishServerApp(db, ANA, 'code', state)).toBe('https://panel.example.test/?server=dev&github=foreign_app');
  agent.stop();
});

test('GitHub is asked once about an app that is fine, and again after it was down', async () => {
  const id = await server();
  const agent = serve(id, { 'setup.get': { ok: true, result: { ...SETUP, git: 'app', app: 'server-of-down' } } });
  github.world.down = true;
  expect(await firstSetup(db, id)).toMatchObject({ installUrl: null, appProblem: 'github_down' });
  github.world.down = false;
  for (let i = 0; i < 3; i++) expect(await firstSetup(db, id)).toMatchObject({ installUrl: 'https://github.com/apps/server-of-down/installations/new', appProblem: null });
  expect(github.world.asked).toHaveLength(2);
  agent.stop();
});

test('back without a state that is known: still on the page of the server that is set up', async () => {
  const agent = serve(await server({}, 'dev'), { 'setup.get': { ok: true, result: SETUP } });
  expect(await finishServerApp(db, ANA, 'code', 'nobody-knows')).toBe('https://panel.example.test/?server=dev&github=not_created');
  agent.stop();
});

test.each([
  ['already_connected', CONNECTED, ''], ['already_connected', { ...CONNECTED, git: 'saved' }, 'server-prod'], ['already_connected', { ...SETUP, fresh: false }, ''],
  ['app_changed', { ...SETUP, git: 'app', app: 'server-prod' }, ''], ['app_changed', { ...SETUP, git: 'app', app: 'server-prod' }, 'an-older-one'],
])('an old page makes no second app: %s', async (problem, setup, knew) => {
  const id = await server();
  const agent = serve(id, { 'setup.get': { ok: true, result: setup } });
  expect(await startServerApp(db, ANA, id, 'QualiSoft', knew)).toEqual({ problem });
  expect(await db.query('SELECT * FROM github_states')).toEqual([]);
  agent.stop();
});

test('starting over replaces the app that the page knew', async () => {
  const id = await server();
  const agent = serve(id, { 'setup.get': { ok: true, result: { ...SETUP, git: 'app', app: 'server-prod' } } });
  expect(await startServerApp(db, ANA, id, 'QualiSoft', 'server-prod')).toHaveProperty('manifest');
  agent.stop();
});
