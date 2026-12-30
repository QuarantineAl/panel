import { beforeEach, expect, test, vi } from 'vitest';
import type { Db } from '../lib/db.ts';
import { connection, disconnect, finishConnect, finishInstall, startConnect } from '../lib/github.ts';
import { listHistory } from '../lib/history.ts';
import { seal, unseal } from '../lib/vault.ts';
import { startFakeGitHub } from '../scripts/fake-github.mjs';
import { testDb } from './helpers/db.ts';

const ANA = { id: 'user-1', email: 'ana@example.com' };
let db: Db;
let github: Awaited<ReturnType<typeof startFakeGitHub>>;
beforeEach(async () => {
  github = await startFakeGitHub();
  vi.stubEnv('GITHUB_API', github.url);
  vi.stubEnv('PANEL_URL', 'https://panel.example.test');
  vi.stubEnv('PANEL_ENCRYPTION_KEY', 'k'.repeat(32));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  delete (globalThis as { panelGitHub?: unknown }).panelGitHub;
  db = await testDb();
  return () => github.close();
});
const stateOf = (action: string) => new URL(action).searchParams.get('state')!;
const create = async () => finishConnect(db, ANA, 'good-code', stateOf((await startConnect(db, ANA, 'QualiSoft')).action));

test('asks GitHub for an app that can start workflows and nothing else', async () => {
  const { action, manifest } = await startConnect(db, ANA, 'QualiSoft');
  expect(action).toMatch(/^https:\/\/github\.com\/organizations\/QualiSoft\/settings\/apps\/new\?state=[\w-]{32}$/);
  const asked = JSON.parse(manifest);
  expect(asked.default_permissions).toEqual({ actions: 'write', metadata: 'read' });
  expect(asked).toMatchObject({ public: false, default_events: [], hook_attributes: { active: false }, redirect_url: 'https://panel.example.test/github/created' });
});

test('created, installed, ready; the key is sealed in the database', async () => {
  expect(await create()).toBe('https://github.com/apps/panel-of-qualisoft/installations/new');
  expect((await connection(db)).state).toBe('created');
  expect(await finishInstall(db, ANA)).toBeNull();
  expect(await connection(db)).toMatchObject({ state: 'ready', repository: 'QualiSoft/platform' });
  expect(JSON.stringify(await db.query('SELECT * FROM github'))).not.toContain('PRIVATE KEY');
  expect(JSON.stringify(await listHistory(db, { limit: 9 }))).not.toMatch(/PRIVATE|ghs_/);
  await finishInstall(db, ANA); // asked again: once in the history
  expect((await listHistory(db, { limit: 9 })).map(({ action }) => action)).toEqual(['github.connect', 'github.create']);
});

test('the way back works once, for who started it, and for an hour', async () => {
  const state = stateOf((await startConnect(db, ANA, 'QualiSoft')).action);
  expect(await finishConnect(db, { id: 'someone-else', email: null }, 'good-code', state)).toBeNull();
  expect(await finishConnect(db, ANA, 'good-code', 'made-up')).toBeNull();
  expect(await finishConnect(db, ANA, '../../app', state)).toBeNull();
  expect(await finishConnect(db, ANA, 'good-code', state)).toBeNull(); // used up by the try before
  const old = stateOf((await startConnect(db, ANA, 'QualiSoft')).action);
  await db.query("UPDATE github_states SET expires_at = now() - interval '1 second'", []);
  expect(await finishConnect(db, ANA, 'good-code', old)).toBeNull();
  expect((await connection(db)).state).toBe('none');
});

test('an app of another organization is not taken', async () => {
  github.world.owner = 'Someone';
  expect(await create()).toBeNull();
});

test.each([
  ['not_installed', { installed: false }], ['many_repositories', { repositories: ['QualiSoft/a', 'QualiSoft/b'] }],
  ['no_workflow', { workflow: false }], ['wrong_rights', { permissions: { actions: 'write', contents: 'write', metadata: 'read' } }], ['github_down', { down: true }],
])('%s: says so, and is not ready', async (problem, over) => {
  await create();
  Object.assign(github.world, over);
  expect(await finishInstall(db, ANA)).toBe(problem);
  expect((await connection(db)).state).toBe('created');
});

test('before the app is created', async () => expect(await finishInstall(db, ANA)).toBe('not_created'));

test('disconnecting forgets the key', async () => {
  await create();
  expect(await disconnect(db, ANA)).toBe('https://github.com/organizations/QualiSoft/settings/apps/panel-of-qualisoft/advanced');
  expect(await db.query('SELECT * FROM github')).toEqual([]);
});

test('the vault: another key or a changed text opens nothing', () => {
  const sealed = seal('secret');
  expect(unseal(sealed)).toBe('secret');
  expect(seal('secret')).not.toBe(sealed);
  expect(() => unseal(sealed.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')))).toThrow();
  vi.stubEnv('PANEL_ENCRYPTION_KEY', 'x'.repeat(32));
  expect(() => unseal(sealed)).toThrow();
  vi.stubEnv('PANEL_ENCRYPTION_KEY', '');
  expect(() => seal('secret')).toThrow('PANEL_ENCRYPTION_KEY');
});
