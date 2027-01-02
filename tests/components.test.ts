import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import type { Db } from '../lib/db.ts';
import { followChanges, newestChange, repeatChange, requestComponent, settingsOf, stopChange } from '../lib/components.ts';
import { finishConnect, finishInstall, startConnect } from '../lib/github.ts';
import { closeOpenEntries, listHistory } from '../lib/history.ts';
import { finish as answered, takeNext } from '../lib/operations.ts';
import { createJoinCode, joinServer, recordReport } from '../lib/servers.ts';
import { startFakeGitHub } from '../scripts/fake-github.mjs';
import { ACCESS_TOKEN, CLIENT_ID, PROJECT_ID, ROLES, startFakeLogin } from '../scripts/fake-login.mjs';
import { component, container, report } from './helpers/report.ts';
import { testDb } from './helpers/db.ts';

const ANA = { id: 'user-1', email: 'ana@example.com' };
let db: Db;
let login: Awaited<ReturnType<typeof startFakeLogin>>;
let github: Awaited<ReturnType<typeof startFakeGitHub>>;
let token: string;
beforeAll(async () => {
  login = await startFakeLogin();
  vi.stubEnv('OIDC_ISSUER', login.issuer);
  vi.stubEnv('OIDC_CLIENT_ID', CLIENT_ID);
  vi.stubEnv('OIDC_PROJECT_ID', PROJECT_ID);
  token = `Bearer ${await login.token()}`;
});
afterAll(() => login.close());
beforeEach(async () => {
  github = await startFakeGitHub();
  vi.stubEnv('GITHUB_API', github.url);
  vi.stubEnv('PANEL_ENCRYPTION_KEY', 'k'.repeat(32));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const name of ['panelGitHub', 'panelRuns', 'panelQueues']) delete (globalThis as any)[name];
  Object.assign(login.person, { status: 200, body: { sub: 'user-1', [ROLES]: { 'panel:admin': {} } } });
  db = await testDb();
  await finishConnect(db, ANA, 'good-code', new URL((await startConnect(db, ANA, 'QualiSoft')).action).searchParams.get('state')!);
  await finishInstall(db, ANA);
  github.world.asked.length = 0;
  return () => github.close();
});

const OPS = ['status', 'deploy.pending'];
const COMPONENTS = [
  component([], { name: 'n8n', title: 'n8n', wanted: false }),
  component([container()], { name: 'kuma', title: 'Kuma', version: '2.1', needs: ['garage'] }),
  component([container()], { name: 'garage', title: 'Garage', lock: 'bucket' }),
  component([container()], { name: 'shop', title: 'Shop', lock: 'own', version: 'dev' }),
  component([container()], { name: 'signoz', title: 'SigNoz' }),
  component([], { name: 'vpn', title: 'VPN', wanted: false, lock: 'install' }),
  component([container()], { name: 'postgres', title: 'Postgres', lock: 'always', always_on: true }),
];
async function server(environment = 'dev', over: object = {}) {
  const joined = (await joinServer(db, { code: await createJoinCode(db, ANA, new Date()), environment, domain: 'example.test' }, new Date()))!;
  await recordReport(db, joined.token, { ...report(), access: 'manage', operations: OPS, components: COMPONENTS, ...over }, new Date());
  return joined.id;
}
const asking = () => ({ authorization: token, accessToken: ACCESS_TOKEN });
const change = (id: string, over: object = {}, typed?: string) => requestComponent(db, asking(), id, { action: 'on', app: 'n8n', version: '', expect: '', ...over }, typed);
const OFF = { action: 'off', app: 'kuma' };
const again = () => { for (const seen of (globalThis as any).panelRuns?.values() ?? []) seen.at = 1; }; // ask GitHub right now
async function settled(id: string) {
  await vi.waitFor(async () => { again(); expect((await newestChange(db, id))!.result).not.toBeNull(); }, { timeout: 4_000, interval: 20 });
  return (await newestChange(db, id))!;
}
const started = () => [...github.world.runs.values()] as any[];

test('turning on: GitHub gets the request, and the change is followed to its end', async () => {
  const id = await server();
  const asked = await change(id) as { id: string };
  expect(started()).toHaveLength(1);
  expect(started()[0]).toMatchObject({ ref: 'main', inputs: { environment: 'dev', action: 'on', app: 'n8n', version: '', expect: '', change_id: asked.id } });
  expect(Math.abs(Number(started()[0].inputs.asked_at) - Date.now() / 1000)).toBeLessThan(5);
  const view = await settled(id);
  expect(view).toMatchObject({ result: 'done', undo: null, log: [] });
  expect(view.steps.map(({ name, state }) => `${name} ${state}`)).toEqual(['allow done', 'write done', 'deploy done']);
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'component.on', result: 'done', actor: 'alice@example.test', detail: { app: 'n8n' } });
});

test('new secrets show as a fourth step', async () => {
  const id = await server();
  github.world.unsaved = true;
  await change(id);
  expect((await settled(id)).steps.map(({ name }) => name)).toEqual(['allow', 'write', 'deploy', 'save']);
});

test.each([
  ['not_allowed', { access: 'people' }], ['not_allowed', { access: 'view' }], ['too_old', { operations: ['status'] }],
])('a server that does not take it: %s', async (code, over) => {
  expect(await change(await server('dev', over))).toEqual({ refused: code });
  expect(github.world.asked).toEqual([]);
});

test.each([
  ['locked', { app: 'vpn' }], ['changed', { action: 'off', app: 'vpn' }], ['locked', { action: 'version', app: 'signoz', version: '1' }],
  ['locked', { action: 'off', app: 'postgres' }], ['locked', { action: 'off', app: 'shop' }], ['locked', { action: 'off', app: 'garage' }], ['locked', { app: 'nothere' }],
  ['changed', { app: 'kuma' }], ['changed', { action: 'off' }], ['changed', { action: 'version', version: '1' }],
  ['bad_version', { version: 'a b' }], ['bad_version', { version: '$(id)' }], ['bad_version', { action: 'destroy' }], ['bad_version', { expect: 'main' }],
])('refused by the panel already: %s %j', async (code, over) => {
  expect(await change(await server(), over)).toEqual({ refused: code });
  expect(started()).toEqual([]);
});

test('the role was taken away since the login', async () => {
  const id = await server();
  login.person.body = { sub: 'user-1' } as never;
  expect(await change(id)).toEqual({ refused: 'no-role' });
});

// A server since platform 1.42.0 says whether an own app is turned off.
const own = (over: object) => ({ components: [component([container()], { name: 'shop', title: 'Shop', lock: 'own', version: 'dev', stopped: false, ...over })] });
test('your own app goes off and on, and keeps the version its deploys gave it', async () => {
  const id = await server('dev', own({}));
  expect(await change(id, { action: 'version', app: 'shop', version: '2' })).toEqual({ refused: 'locked' });
  expect(await change(id, { action: 'on', app: 'shop', version: 'dev' })).toEqual({ refused: 'changed' });
  expect(await change(id, { action: 'off', app: 'shop' })).toHaveProperty('id');
  expect(started().at(-1).inputs).toMatchObject({ action: 'off', app: 'shop', version: '' });
  const off = await server('two', own({ wanted: false, stopped: true, containers: [] }));
  expect(await change(off, { action: 'on', app: 'shop', version: 'dev' })).toHaveProperty('id');
  const never = await server('three', own({ wanted: false, containers: [], version: '' }));
  expect(await change(never, { action: 'on', app: 'shop' })).toEqual({ refused: 'locked' });
});

test('turning your own app off failed: it can be undone', async () => {
  const id = await server('dev', own({}));
  github.world.fail = 'deploy';
  await change(id, { action: 'off', app: 'shop' });
  const { undo } = await settled(id);
  expect(undo).toEqual({ action: 'on', version: 'dev' });
  github.world.fail = null;
  expect(await change(id, { app: 'shop', ...undo })).toHaveProperty('id');
});

test('turning off on prod needs the name of what goes off', async () => {
  const prod = await server('prod');
  const off = { ...OFF, expect: 'a'.repeat(40) };
  expect(await change(prod, off, 'prod')).toEqual({ refused: 'typed' });
  expect(await change(prod, off, 'kuma')).toHaveProperty('id');
});

test('what must be typed: the app when others use it, and prod always', async () => {
  const dev = await server('dev', { components: COMPONENTS.map((c) => (c.name === 'garage' ? { ...c, lock: '' } : c)) });
  expect(await change(dev, { action: 'off', app: 'garage' })).toEqual({ refused: 'typed' });
  expect(await change(dev, { action: 'off', app: 'garage' }, ' Garage ')).toHaveProperty('id');
  const prod = await server('prod');
  const expect_ = 'a'.repeat(40);
  expect(await change(prod, { expect: expect_ })).toEqual({ refused: 'typed' });
  expect(await change(prod, {}, 'prod')).toEqual({ refused: 'bad_request' }); // nobody saw the list
  expect(await change(prod, { expect: expect_ }, 'prod')).toHaveProperty('id');
  expect(started().at(-1).inputs).toMatchObject({ environment: 'prod', expect: expect_ });
});

test('one change at a time on a server, and others are free', async () => {
  github.world.auto = false;
  const dev = await server();
  const [a, b] = await Promise.all([change(dev), change(dev, OFF)]);
  expect([a, b].filter((one) => 'id' in one)).toHaveLength(1);
  expect([a, b]).toContainEqual({ refused: 'busy' });
  expect(await change(await server('test'))).toHaveProperty('id');
});

test('SigNoz off: stopping it is a step of its own, and can be tried again', async () => {
  const id = await server();
  github.world.fail = 'stop';
  await change(id, { action: 'off', app: 'signoz' });
  const failed = await settled(id);
  expect(failed.steps.map(({ name, state }) => `${name} ${state}`)).toEqual(['allow done', 'write done', 'deploy done', 'stop failed']);
  expect(failed).toMatchObject({ result: 'failed', failedStep: 'stop', undo: { action: 'on', version: '' } });
  github.world.fail = null;
  expect(await repeatChange(db, asking(), id)).toEqual({});
  expect(await settled(id)).toMatchObject({ result: 'done' });
});

test('SigNoz off, before GitHub lists that job: the step is there from the start', async () => {
  const id = await server();
  github.world.auto = false;
  await change(id, { action: 'off', app: 'signoz' });
  started()[0].jobs.splice(1);
  expect((await newestChange(db, id))!.steps.map(({ name }) => name)).toEqual(['allow', 'write', 'deploy', 'stop']);
});

test('off in git and still running: it can be stopped', async () => {
  const components = COMPONENTS.map((c) => (c.name === 'signoz' ? { ...c, wanted: false } : c));
  expect(await change(await server('dev', { components }), { action: 'off', app: 'signoz' })).toHaveProperty('id');
});

test('the VPN goes off only with its name', async () => {
  const id = await server('dev', { components: [component([], { name: 'vpn', title: 'VPN', interface_up: true })] });
  expect(await change(id, { action: 'off', app: 'vpn' })).toEqual({ refused: 'typed' });
  expect(await change(id, { action: 'off', app: 'vpn' }, 'vpn')).toHaveProperty('id');
});

test('a failed change that arrived later after all: the next one may go', async () => {
  const id = await server();
  github.world.fail = 'deploy';
  const asked = await change(id, { action: 'version', app: 'kuma', version: '9' }) as { id: string };
  await settled(id);
  expect(await change(id)).toEqual({ refused: 'unfinished' });
  const [row] = await db.query<any>('SELECT last_report AS report FROM servers WHERE id = $1', [id]);
  await db.query('UPDATE servers SET last_report = $2 WHERE id = $1', [id, { ...row.report, changes: [asked.id] }]);
  expect(await change(id)).toHaveProperty('id');
});

test('a failed deploy: its reason, undo, and try again from there', async () => {
  const id = await server();
  Object.assign(github.world, { fail: 'deploy' });
  await change(id, OFF);
  const failed = await settled(id);
  expect(failed).toMatchObject({ result: 'failed', failedStep: 'deploy', undo: { action: 'on', version: '2.1' } });
  expect(failed.log).toContain('[quarantine] ERROR: the check failed');
  github.world.fail = null;
  expect(await repeatChange(db, asking(), id)).toEqual({});
  expect(github.world.asked).toContain('POST /repos/QualiSoft/platform/actions/runs/1000/rerun-failed-jobs');
  expect(await settled(id)).toMatchObject({ result: 'done', undo: null });
  expect((await listHistory(db, { limit: 2 })).map(({ action, result }) => `${action} ${result}`)).toEqual(['component.again done', 'component.off done']);
});

test('GitHub still shows the old try for a moment: that is not the answer', async () => {
  const id = await server();
  github.world.fail = 'deploy';
  await change(id); await settled(id);
  const run = started()[0];
  await repeatChange(db, asking(), id);
  Object.assign(run, { run_attempt: 1 });
  again();
  expect((await newestChange(db, id))!.result).toBeNull();
});

test.each(['allow', 'write'])('refused at "%s": nothing was saved, so nothing to undo or repeat', async (step) => {
  const id = await server();
  Object.assign(github.world, { fail: step, error: "ERROR: this server doesn't let panels change components." });
  await change(id);
  expect(await settled(id)).toMatchObject({ result: 'failed', failedStep: step, undo: null });
  expect(await repeatChange(db, asking(), id)).toEqual({ refused: 'changed' });
});

test('GitHub refuses: nothing started, and the next one may', async () => {
  const id = await server();
  github.world.workflow = false;
  expect(await change(id)).toEqual({ refused: 'github_refused' });
  github.world.workflow = true;
  expect(await change(id)).toHaveProperty('id');
});

test('the answer got lost, but GitHub has the run: found by its name', async () => {
  const id = await server();
  github.world.loseAnswer = true;
  expect(await change(id)).toHaveProperty('id');
  expect(await settled(id)).toMatchObject({ result: 'done' });
});

test('GitHub is down: the change goes on, and the page says that it can not see it', async () => {
  const id = await server();
  await change(id);
  github.world.down = true;
  again();
  expect(await newestChange(db, id)).toMatchObject({ silent: true, result: null });
  github.world.down = false;
  expect(await settled(id)).toMatchObject({ silent: false, result: 'done' });
});

test('never reached GitHub: given up after two minutes', async () => {
  const id = await server();
  github.world.down = true;
  await change(id);
  github.world.down = false;
  await newestChange(db, id);
  await db.query("UPDATE component_changes SET asked_at = asked_at - interval '3 minutes'", []);
  again();
  await followChanges(db);
  expect(await newestChange(db, id)).toMatchObject({ result: 'not_started', undo: null });
});

test('no runner for 15 minutes: stopped, so that it does not happen tomorrow', async () => {
  const id = await server();
  github.world.auto = false;
  await change(id);
  await db.query("UPDATE component_changes SET asked_at = asked_at - interval '16 minutes'", []);
  await newestChange(db, id);
  expect(started()[0].conclusion).toBe('cancelled');
  expect(await settled(id)).toMatchObject({ result: 'no_runner', undo: null });
});

test('it can be stopped while it waits, and not once it runs', async () => {
  const id = await server();
  github.world.auto = false;
  await change(id);
  await newestChange(db, id);
  expect(await stopChange(db, asking(), id)).toEqual({});
  expect(await settled(id)).toMatchObject({ result: 'cancelled', failedStep: 'allow', undo: null });
  await change(id);
  Object.assign(started()[1].jobs[0], { status: 'in_progress' });
  again();
  await newestChange(db, id);
  expect(await stopChange(db, asking(), id)).toEqual({ refused: 'changed' });
});

test('stopped too late: the panel looks again, and git may have it already', async () => {
  const id = await server();
  github.world.auto = false;
  await change(id);
  await newestChange(db, id); // it still waits
  const jobs = started()[0].jobs;
  Object.assign(jobs[0], { status: 'completed', conclusion: 'success' });
  Object.assign(jobs[1], { status: 'in_progress' });
  expect(await stopChange(db, asking(), id)).toEqual({ refused: 'changed' });
  // Someone cancels it on GitHub while it writes: nobody knows whether it did.
  Object.assign(started()[0], { status: 'completed', conclusion: 'cancelled' });
  Object.assign(jobs[1], { status: 'completed', conclusion: 'cancelled' });
  expect(await settled(id)).toMatchObject({ result: 'cancelled', failedStep: 'write', undo: { action: 'off' } });
});

test('a failed change is in git, so the next deploy brings it: first undo it', async () => {
  const id = await server();
  github.world.fail = 'deploy';
  await change(id);
  await settled(id);
  expect(await change(id, OFF)).toEqual({ refused: 'unfinished' });
  expect(await newestChange(db, id)).toMatchObject({ app: 'n8n', undo: { action: 'off' } });
  github.world.fail = null;
  expect(await change(id, { action: 'off' })).toHaveProperty('id');
  await settled(id);
  expect(await change(id, OFF)).toHaveProperty('id');
});

test('lost for hours, and then GitHub answers: the change ends as it did', async () => {
  const id = await server();
  await change(id);
  await db.query("UPDATE component_changes SET asked_at = asked_at - interval '4 hours'", []);
  github.world.down = true;
  again();
  expect(await newestChange(db, id)).toMatchObject({ result: 'unconfirmed' });
  github.world.down = false;
  await vi.waitFor(async () => { again(); expect(await newestChange(db, id)).toMatchObject({ result: 'done' }); });
});

test('a newer deploy took its place in the line', async () => {
  const id = await server();
  github.world.auto = false;
  await change(id);
  const run = started()[0];
  Object.assign(run, { status: 'completed', conclusion: 'cancelled' });
  run.jobs.forEach((job: any, i: number) => Object.assign(job, { status: 'completed', conclusion: ['success', 'success', 'cancelled'][i] ?? 'skipped' }));
  // Or someone cancelled it on GitHub: it looks the same, so it can be undone.
  expect(await newestChange(db, id)).toMatchObject({ result: 'replaced', undo: { action: 'off' } });
});

test('the panel restarts in the middle: the change is picked up again', async () => {
  const id = await server();
  github.world.auto = false;
  await change(id);
  delete (globalThis as any).panelRuns;
  await closeOpenEntries(db);
  expect((await listHistory(db, { limit: 1 }))[0].result).toBeNull();
  const run = started()[0];
  Object.assign(run, { status: 'completed', conclusion: 'success' });
  run.jobs.forEach((job: any) => Object.assign(job, { status: 'completed', conclusion: 'success' }));
  await followChanges(db);
  expect((await listHistory(db, { limit: 1 }))[0].result).toBe('done');
});

test('undo after a failed deploy: the server went back by itself, and git must too', async () => {
  const id = await server();
  github.world.fail = 'deploy';
  await change(id);
  const { undo } = await settled(id);
  expect(undo).toEqual({ action: 'off', version: '' });
  github.world.fail = null;
  expect(await change(id, { action: 'version', version: '1' })).toEqual({ refused: 'changed' });
  expect(await change(id, { ...undo })).toHaveProperty('id');
  expect(started().at(-1).inputs).toMatchObject({ action: 'off', app: 'n8n' });
  expect(await settled(id)).toMatchObject({ result: 'done' });
  expect(await change(id, { action: 'off' })).toEqual({ refused: 'changed' }); // only once
});

test('an undo that the server refuses: the failed change is not forgotten', async () => {
  const id = await server('dev', SETS);
  await answering(id, [setting('MAX', { value: '150' })]);
  github.world.fail = 'deploy';
  const failed = await set(id, { MAX: '300' }) as { id: string };
  await settled(id);
  github.world.fail = 'allow';
  expect(await set(id, { MAX: '150' })).toHaveProperty('id');
  const view = await settled(id);
  expect(view).toMatchObject({ failedStep: 'allow', undo: null, again: false, standing: { id: failed.id, action: 'set', failedStep: 'deploy', undo: { data: { values: { MAX: '150' } } } } });
  github.world.fail = null;
  expect(await change(id)).toEqual({ refused: 'unfinished' });
  expect(await set(id, { MAX: '150' })).toHaveProperty('id');
  expect(await settled(id)).toMatchObject({ result: 'done', standing: null });
  expect(await change(id)).toHaveProperty('id');
});

test('GitHub does not answer: the page does not wait for it', async () => {
  const id = await server();
  await change(id);
  again();
  github.world.hang = true;
  const from = Date.now();
  expect(await newestChange(db, id, 100)).toMatchObject({ app: 'n8n' });
  expect(Date.now() - from).toBeLessThan(1_000);
});

const setting = (key: string, over: object = {}) => ({ key, title: `T ${key}`, help: '', type: 'number', default: '100', min: '50', max: '1000', options: [], restarts: true, value: null, ...over });
// The server's agent: answers what is asked until the test ends.
async function answering(id: string, settings: object[], over: object = {}) {
  const stop = new AbortController();
  onTestFinished(() => stop.abort());
  void (async () => {
    while (!stop.signal.aborted) {
      const message = await takeNext(id, stop.signal);
      if (message) await answered(db, id, message.id, { ok: true, result: { settings, ...over } });
    }
  })();
}
const SETS = { operations: [...OPS, 'settings.get'] };
const set = (id: string, values: object, over: object = {}, typed?: string) => change(id, { action: 'set', app: 'postgres', data: { values }, ...over }, typed);

test('settings: what is sent, the history with old and new, and undo', async () => {
  const id = await server('dev', SETS);
  await answering(id, [setting('MAX', { value: '150' }), setting('LIMIT')]);
  expect(await settingsOf(db, id, 'postgres')).toMatchObject({ settings: [{ key: 'MAX', value: '150' }, { key: 'LIMIT' }] });
  const values = { MAX: '300', LIMIT: '60' };
  expect(await set(id, values)).toHaveProperty('id');
  expect(started()[0].inputs).toMatchObject({ action: 'set', app: 'postgres', version: '', data: JSON.stringify({ values }) });
  const back = { action: 'set', version: '', data: { values: { MAX: '150', LIMIT: null } } };
  expect(await settled(id)).toMatchObject({ action: 'set', result: 'done', undo: back });
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({
    action: 'component.set', result: 'done', detail: { app: 'Postgres', settings: [{ title: 'T MAX', from: '150', to: '300' }, { title: 'T LIMIT', from: '100, the default', to: '60' }] },
  });
});

test('settings that are refused before anything starts', async () => {
  const id = await server('dev', SETS);
  await answering(id, [setting('MAX', { value: '150' })]);
  expect(await set(id, { MAX: '5000' })).toEqual({ refused: 'bad_value' });
  expect(await set(id, { OTHER: '60' })).toEqual({ refused: 'locked' });
  expect(await set(id, { MAX: '150' })).toEqual({ refused: 'changed' });
  for (const wrong of [{}, { MAX: 5 }, { 'A-B': '1' }]) expect(await set(id, wrong)).toEqual({ refused: 'bad_version' });
  expect(await set(id, { MAX: '60' }, { app: 'nothere' })).toEqual({ refused: 'locked' });
  expect(started()).toEqual([]);
  const old = await server('prod');
  expect(await set(old, { MAX: '60' })).toEqual({ refused: 'settings_too_old' });
});

test('settings on prod want its name', async () => {
  const id = await server('prod', SETS);
  await answering(id, [setting('MAX')]);
  expect(await set(id, { MAX: '60' }, { expect: 'a'.repeat(40) })).toEqual({ refused: 'typed' });
  expect(await set(id, { MAX: '60' }, {}, 'prod')).toEqual({ refused: 'bad_request' });
  expect(await set(id, { MAX: '60' }, { expect: 'a'.repeat(40) }, 'prod')).toHaveProperty('id');
});

test('settings that failed are in git: nothing else starts, but they can be put back', async () => {
  const id = await server('dev', SETS);
  await answering(id, [setting('MAX', { value: '150' })]);
  github.world.fail = 'deploy';
  await set(id, { MAX: '300' });
  expect(await settled(id)).toMatchObject({ failedStep: 'deploy', undo: { data: { values: { MAX: '150' } } } });
  expect(await change(id)).toEqual({ refused: 'unfinished' });
  expect(await set(id, { MAX: '200' })).toEqual({ refused: 'unfinished' });
  github.world.fail = null;
  // The server still has the old value, so from there it looks like no change.
  expect(await set(id, { MAX: '150' })).toHaveProperty('id');
  await settled(id);
  expect(await change(id)).toHaveProperty('id');
});

const SECRETS = { secrets: [{ key: 'MAIL_PASSWORD', title: 'Mail password', help: '', set: true }], recipient: `age1${'q'.repeat(58)}`, problem: '' };
const SEALED = btoa('only the server opens this');
const secret = (id: string, data: object = { key: 'MAIL_PASSWORD', sealed: SEALED }, over: object = {}) => change(id, { action: 'secret', app: 'shop', data, ...over });

test('a secret: passed on encrypted, in no table, and it can be put back', async () => {
  const id = await server('dev', SETS);
  await answering(id, [], SECRETS);
  expect(await settingsOf(db, id, 'shop')).toMatchObject({ secrets: [{ key: 'MAIL_PASSWORD', set: true, changedAt: null }], now: expect.any(Number) });
  const asked = await secret(id) as { id: string };
  expect(JSON.parse(started()[0].inputs.data)).toEqual({ key: 'MAIL_PASSWORD', sealed: SEALED });
  const back = { key: 'MAIL_PASSWORD', change: asked.id };
  expect(await settled(id)).toMatchObject({ action: 'secret', result: 'done', undo: { action: 'secret-undo', data: back } });
  expect(await settingsOf(db, id, 'shop')).toMatchObject({ secrets: [{ changedAt: expect.any(String) }] });
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'component.secret', result: 'done', detail: { app: 'Shop', secret: 'Mail password' } });
  for (const table of ['component_changes', 'audit_log']) expect(JSON.stringify(await db.query(`SELECT * FROM ${table}`))).not.toContain(SEALED);
  expect(await secret(id, back, { action: 'secret-undo' })).toHaveProperty('id');
  expect(await settled(id)).toMatchObject({ action: 'secret-undo', result: 'done' });
});

test('secrets that are refused before anything starts', async () => {
  const id = await server('dev', SETS);
  await answering(id, [setting('MAX')], { ...SECRETS, problem: 'not_loaded' });
  expect(await secret(id)).toEqual({ refused: 'not_loaded' });
  expect(await secret(id, { key: 'OTHER', sealed: SEALED })).toEqual({ refused: 'locked' });
  expect(await secret(id, { key: 'MAX', sealed: SEALED })).toEqual({ refused: 'locked' });
  for (const wrong of [{ key: 'MAIL_PASSWORD', sealed: 'plain text!' }, { key: 'MAIL_PASSWORD' }, { sealed: SEALED }]) expect(await secret(id, wrong)).toEqual({ refused: 'bad_version' });
  expect(started()).toEqual([]);
});

test('a secret that failed is in git: only putting it back may start', async () => {
  const id = await server('dev', SETS);
  await answering(id, [], SECRETS);
  github.world.fail = 'deploy';
  const asked = await secret(id) as { id: string };
  await settled(id);
  expect(await secret(id)).toEqual({ refused: 'unfinished' });
  github.world.fail = null;
  expect(await secret(id, { key: 'MAIL_PASSWORD', change: asked.id }, { action: 'secret-undo' })).toHaveProperty('id');
});

const MACHINES = { operations: [...OPS, 'machine.list'], components: [...COMPONENTS, component([container()], { name: 'zitadel', title: 'Zitadel', lock: 'always', always_on: true })] };
const BOT = { name: 'report-bot', app: 'shop', role: 'shop:read' };
const machine = (id: string, over: object = {}, app = 'kuma', typed?: string, expect = '') => change(id, { action: 'machine-add', app, expect, data: { ...BOT, ...over } }, typed);

test('a program: what is sent, the history, and nothing to undo', async () => {
  const id = await server('dev', MACHINES);
  expect(await machine(id)).toHaveProperty('id');
  expect(started()[0].inputs).toMatchObject({ action: 'machine-add', app: 'kuma', version: '', data: JSON.stringify(BOT) });
  expect(await settled(id)).toMatchObject({ result: 'done', undo: null, again: false, program: 'report-bot' });
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'component.machine-add', result: 'done', detail: { app: 'Kuma', program: 'report-bot', role: 'shop:read' } });
  expect(await machine(id, { name: 'other' }, 'zitadel')).toHaveProperty('id');
  await settled(id);
  expect((await listHistory(db, { limit: 1 }))[0].detail).toMatchObject({ program: 'other', elsewhere: true });
});

test('programs that are refused before anything starts', async () => {
  const id = await server('dev', MACHINES);
  for (const wrong of [{ name: 'Report' }, { name: '-a' }, { name: 'a'.repeat(64) }, { role: 'a b' }, { app: '$(id)' }]) expect(await machine(id, wrong)).toEqual({ refused: 'bad_version' });
  expect(await machine(id, { app: 'panel', role: 'panel:admin' })).toEqual({ refused: 'locked' });
  expect(await machine(id, {}, 'nothere')).toEqual({ refused: 'locked' });
  expect(await machine(await server('old'))).toEqual({ refused: 'programs_too_old' });
  const prod = await server('prod', MACHINES);
  expect(await machine(prod, {}, 'kuma', undefined, 'a'.repeat(40))).toEqual({ refused: 'typed' });
  expect(started()).toEqual([]);
  expect(await machine(prod, {}, 'kuma', 'prod', 'a'.repeat(40))).toHaveProperty('id');
});

test.each([['allow', false], ['write', true], ['deploy', true]])('a program that failed at "%s": can be repeated %s', async (step, again) => {
  const id = await server('dev', MACHINES);
  github.world.fail = step;
  await machine(id);
  expect(await settled(id)).toMatchObject({ failedStep: step, undo: null, again });
  github.world.fail = null;
  expect(await repeatChange(db, asking(), id)).toEqual(again ? {} : { refused: 'changed' });
  if (again) expect(await settled(id)).toMatchObject({ result: 'done' });
  expect(await change(id)).toHaveProperty('id'); // it stops nobody
});
