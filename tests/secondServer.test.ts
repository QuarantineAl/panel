// Adding a dev server beside prod: the command, and the code for it.
import { beforeEach, expect, test, vi } from 'vitest';
import type { Db } from '../lib/db.ts';
import { listHistory } from '../lib/history.ts';
import { newServer } from '../lib/secondServer.ts';
import { createJoinCode, joinServer, recordReport } from '../lib/servers.ts';
import { testDb } from './helpers/db.ts';
import { NOW, report } from './helpers/report.ts';

const ANA = { id: 'ana', email: 'ana@example.test' };
const DEV = { environment: 'dev', domain: 'dev.example.test' };
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
let db: Db;
beforeEach(async () => { db = await testDb(); vi.stubEnv('PANEL_URL', 'https://panel.example.test'); });

async function server(environment: string, domain: string, over: object | null = {}) {
  const joined = (await joinServer(db, { code: await createJoinCode(db, ANA, NOW), environment, domain }, NOW))!;
  if (over) await recordReport(db, joined.token, { ...report(), core_version: '1.41.0', ...over }, NOW);
}
const add = (domain: string, when = NOW) => newServer(db, ANA, domain, when);
const made = async (domain = DEV.domain) => { const it = await add(domain); if ('problem' in it) throw new Error(it.problem); return it; };

test('the command installs the release that prod runs; the code is not in it', async () => {
  await server('prod', 'example.test');
  const { command, code } = await made(' Dev.Example.Test ');
  expect(command).toBe('curl -fsSL https://raw.githubusercontent.com/QuarantineAl/platform/main/install.sh | sudo bash -s -- --setup --version 1.41.0 --join https://panel.example.test --domain dev.example.test');
  expect(code).toMatch(/^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({ action: 'join_code.create', actor: 'ana@example.test' });
});

test('the code works for an hour, once, and only for a dev server', async () => {
  await server('prod', 'example.test');
  const { code } = await made();
  expect(await joinServer(db, { code, environment: 'prod', domain: 'example.test' }, at(1))).toBeNull();
  expect(await joinServer(db, { code, ...DEV }, at(3600))).toBeNull();
  expect(await joinServer(db, { code, ...DEV }, at(3599))).not.toBeNull();
  expect(await joinServer(db, { code, ...DEV }, at(3599))).toBeNull();
});

test('a new code ends the one before; codes made by hand stay', async () => {
  await server('prod', 'example.test');
  const byHand = await createJoinCode(db, ANA, NOW);
  const first = await made();
  const second = await made();
  expect(await joinServer(db, { code: first.code, ...DEV }, NOW)).toBeNull();
  expect(await joinServer(db, { code: second.code, ...DEV }, NOW)).not.toBeNull();
  expect(await joinServer(db, { code: byHand, ...DEV }, NOW)).not.toBeNull();
});

test.each(['', 'dev', 'dev.example.test;id', 'https://dev.example.test', 'dev.example.test --env prod', '-x.example.test', 'dev.example.123'])('not an address: "%s"', async (domain) => {
  await server('prod', 'example.test');
  expect(await add(domain)).toEqual({ problem: 'bad_address' });
});

test('a name or an address that is taken', async () => {
  await server('prod', 'example.test');
  expect(await add('example.test')).toEqual({ problem: 'address_taken' });
  await server('dev', 'dev.example.test', null); // it stopped before it ever called: try again
  await made();
  await server('dev', 'dev.example.test');
  expect(await add('dev2.example.test')).toEqual({ problem: 'name_taken' });
});

test('no command without a prod server that answered and is new enough', async () => {
  expect(await add('dev.example.test')).toEqual({ problem: 'no_prod' });
  await server('prod', 'example.test', null);
  expect(await add('dev.example.test')).toEqual({ problem: 'not_reachable' });
  for (const core_version of ['1.40.9', '1.9.0', '1.41.0; id', '']) {
    await server('prod', 'example.test', { core_version });
    expect(await add('dev.example.test')).toEqual({ problem: 'too_old' });
  }
  await server('prod', 'example.test', { core_version: '2.0.0' });
  expect((await made()).command).toContain('--version 2.0.0 ');
});
