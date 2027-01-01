import { beforeEach, expect, test, vi } from 'vitest';
import type { Db } from '../lib/db.ts';
import { listHistory } from '../lib/history.ts';
import { setupCode } from '../lib/joinCode.ts';
import { finish, takeNext } from '../lib/operations.ts';
import { createJoinCode, joinServer, recordReport, revokeServer } from '../lib/servers.ts';
import { firstSetup } from '../lib/setup.ts';
import { testDb } from './helpers/db.ts';
import { report } from './helpers/report.ts';

let db: Db;
beforeEach(async () => { db = await testDb(); });
const DEV = { environment: 'dev', domain: 'dev.example.test' };
const REPLY = {
  fresh: true, git: 'local', app: '', repository: '', email: false, backup: { state: 'off', last: '', public_key: '' }, job: null, recipient: `age1${'q'.repeat(58)}`,
};

test("setup's own code joins once, and the history says who made it", async () => {
  const code = await setupCode(db, new Date());
  expect(await joinServer(db, { code, ...DEV }, new Date())).not.toBeNull();
  expect(await joinServer(db, { code, ...DEV }, new Date())).toBeNull();
  expect((await listHistory(db, { limit: 5 })).map(({ action, actor }) => `${action} ${actor}`)).toEqual(['server.join setup', 'join_code.create setup']);
});

async function server(operations: string[], seen = new Date()) {
  const joined = (await joinServer(db, { code: await createJoinCode(db, { id: 'a', email: null }, new Date()), ...DEV }, new Date()))!;
  await recordReport(db, joined.token, { ...report(), operations }, seen);
  return joined.id;
}
async function answer(id: string, reply: object) {
  const message = await takeNext(id, new AbortController().signal);
  expect(message).toMatchObject({ op: 'setup.get', args: {} });
  await finish(db, id, message!.id, reply);
}

test('how far a new server is', async () => {
  const id = await server(['setup.get']);
  const [setup] = await Promise.all([firstSetup(db, id), answer(id, { ok: true, result: REPLY })]);
  expect(setup).toMatchObject({ git: 'local', email: false, backup: { state: 'off' } });
});

test.each([['a failure', { ok: false, code: 'internal' }], ['nonsense', { ok: true, result: { ...REPLY, git: 'x' } }]])('no answer: %s', async (_, reply) => {
  const id = await server(['setup.get']);
  const [setup] = await Promise.all([firstSetup(db, id), answer(id, reply)]);
  expect(setup).toBe('no_answer');
});

test('no list: an older server, one that is silent, and one nobody knows', async () => {
  expect(await firstSetup(db, await server([]))).toBeNull();
  expect(await firstSetup(db, await server(['setup.get'], new Date(Date.now() - 60_000)))).toBeNull();
  expect(await firstSetup(db, '0b6e2c1a-1111-4222-8333-444455556666')).toBeNull();
});

test('no list: not made with setup', async () => {
  const id = await server(['setup.get']);
  const [setup] = await Promise.all([firstSetup(db, id), answer(id, { ok: true, result: { ...REPLY, fresh: false } })]);
  expect(setup).toBeNull();
});

test('removed and set up again at the same address: starts from nothing', async () => {
  const id = await server(['setup.get'], new Date());
  await db.query("INSERT INTO setup_steps (server_id, step, set_aside_by, at) VALUES ($1, 'backups', 'a', now())", [id]);
  await db.query("INSERT INTO component_changes (id, server_id, app, action, version, was_on, was_version, asked_at, result, finished_at) VALUES (gen_random_uuid(), $1, 'panel', 'first-save', '', true, '', now() - interval '1 day', 'done', now())", [id]);
  await revokeServer(db, id, { id: 'a', email: null }, new Date());
  expect(await server(['setup.get'])).toBe(id);
  const [setup] = await Promise.all([firstSetup(db, id), answer(id, { ok: true, result: REPLY })]);
  expect(setup).toMatchObject({ aside: [], save: null });
});
