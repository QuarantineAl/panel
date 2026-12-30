import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Db } from '../lib/db.ts';
import { closeOpenEntries, forgetOldEntries, listHistory } from '../lib/history.ts';
import { ask, changeState, finish, startChange, takeNext } from '../lib/operations.ts';
import { createJoinCode, joinServer } from '../lib/servers.ts';
import { testDb } from './helpers/db.ts';

const ALICE = { id: 'user-1', email: 'alice@example.com' };
const ANA = { user_id: '11', email: 'ana@example.com' };
const LIST = { group: 'team', search: '', offset: 0, limit: 50 } as const;
const PERSON = { ...ANA, email_verified: true, name: 'Findme', state: 'active', team: true, zitadel_admin: false, shared_email: false, roles: [] };
let db: Db;
let dev: string;
let prod: string;
const never = new AbortController().signal;
const join = async (environment: string) => (await joinServer(db, { code: await createJoinCode(db, ALICE, new Date()), environment, domain: 'example.com' }, new Date()))!.id;
beforeEach(async () => {
  delete (globalThis as { panelQueues?: unknown }).panelQueues;
  db = await testDb();
  [dev, prod] = [await join('dev'), await join('prod')];
});
afterEach(() => { vi.useRealTimers(); });
const fakeTime = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
const next = (server: string) => takeNext(server, never);
const remove = (server = dev, actor = ALICE) => startChange(db, server, 'person.remove', ANA, actor);
const result = async (id: string) => (await db.query('SELECT result FROM audit_log WHERE operation_id = $1', [id]))[0].result;

test('a waiting agent gets a question at once, and its reply comes back', async () => {
  const waiting = next(dev);
  const answer = ask(dev, 'people.list', LIST);
  const message = (await waiting)!;
  expect(message).toEqual({ op: 'people.list', id: expect.any(String), args: LIST });
  expect(await finish(db, dev, message.id, { ok: true, result: { total: 1, people: [{ ...PERSON, extra: 1 }] } })).toBe(true);
  expect(await answer).toEqual({ ok: true, result: { total: 1, people: [PERSON] } });
});

test('with nothing to do the agent is let go after 25 seconds, or when it hangs up', async () => {
  fakeTime();
  const done = vi.fn();
  void next(dev).then(done);
  await vi.advanceTimersByTimeAsync(24_000);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(done).toHaveBeenCalledWith(null);
  const hangup = new AbortController();
  const gone = takeNext(dev, hangup.signal);
  hangup.abort();
  expect(await gone).toBeNull();
});

test('a question nobody answers, or with an odd answer, is "no answer"', async () => {
  fakeTime();
  const silent = ask(dev, 'signup.get', {});
  const { id } = (await next(dev))!;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(await silent).toEqual({ ok: false, code: 'no_answer' });
  expect(await finish(db, dev, id, { ok: true, result: { open: true, switchable: true } })).toBe(false); // too late
  for (const reply of [null, 'x', {}, { ok: true }, { ok: true, result: { open: 'yes' } }, { ok: false, code: '<b>' }]) {
    const odd = ask(dev, 'signup.get', {});
    await finish(db, dev, (await next(dev))!.id, reply);
    expect(await odd).toEqual({ ok: false, code: 'no_answer' });
  }
});

test('a change: what the server gets, and what the history keeps', async () => {
  const id = await startChange(db, dev, 'person.add', { email: 'new@example.com', given_name: 'Findme', family_name: 'Too', roles: [{ app: 'n8n', role: 'n8n:access' }] }, ALICE);
  const message = (await next(dev))!;
  expect(message).toMatchObject({ op: 'person.add', id, actor: 'alice@example.com', args: { given_name: 'Findme' } });
  expect(message.expires_at! - Date.now() / 1000).toBeGreaterThan(55);
  expect(message.expires_at! - Date.now() / 1000).toBeLessThanOrEqual(60);
  expect(await changeState(db, id)).toEqual({ state: 'waiting' });
  const added = { user_id: '12', email_sent: false, roles_failed: [] };
  await finish(db, dev, id, { ok: true, result: added });
  expect(await changeState(db, id)).toEqual({ state: 'done', result: added });
  expect((await listHistory(db, { limit: 1 }))[0]).toMatchObject({
    actor: 'alice@example.com', action: 'person.add', server: 'dev', target: 'new@example.com', result: 'done', detail: { roles: [{ app: 'n8n', role: 'n8n:access' }] },
  });
  const all = JSON.stringify(await db.query('SELECT * FROM audit_log'));
  expect(all).not.toContain('Findme');
});

test('people never reach the database', async () => {
  const answer = ask(dev, 'people.list', { ...LIST, search: 'Findme' });
  await finish(db, dev, (await next(dev))!.id, { ok: true, result: { total: 1, people: [PERSON] } });
  await answer;
  const tables = await db.query<{ t: string }>("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public'");
  for (const { t } of tables) expect(JSON.stringify(await db.query(`SELECT * FROM ${t}`))).not.toMatch(/Findme|ana@/);
});

test('one server never sees or answers what is meant for another', async () => {
  const id = await remove(dev);
  fakeTime();
  const other = next(prod);
  await vi.advanceTimersByTimeAsync(25_000);
  expect(await other).toBeNull();
  expect(await finish(db, prod, id, { ok: true, result: {} })).toBe(false);
  expect(await changeState(db, id)).toEqual({ state: 'waiting' });
  const question = ask(dev, 'signup.get', {});
  const queued = (globalThis as any).panelQueues.get(dev).list[1].message.id;
  expect(await finish(db, prod, queued, { ok: true, result: { open: true, switchable: true } })).toBe(false);
  await vi.advanceTimersByTimeAsync(20_000);
  expect((await question).ok).toBe(false);
});

test('one change at a time: the same one again until it is answered', async () => {
  const [first, second, elsewhere] = [await remove(), await remove(), await remove(prod)];
  expect((await next(dev))!.id).toBe(first);
  expect((await next(dev))!.id).toBe(first);
  expect((await next(prod))!.id).toBe(elsewhere);
  await finish(db, dev, first, { ok: false, code: 'panel_admin', error: 'x' });
  expect(await changeState(db, first)).toEqual({ state: 'refused', code: 'panel_admin' });
  expect((await next(dev))!.id).toBe(second);
});

test('no answer: nobody can tell, until a late one arrives', async () => {
  fakeTime();
  const id = await remove();
  await vi.advanceTimersByTimeAsync(159_000);
  expect(await changeState(db, id)).toEqual({ state: 'waiting' });
  await vi.advanceTimersByTimeAsync(1_000);
  vi.useRealTimers();
  await vi.waitFor(async () => expect((await changeState(db, id))!.state).toBe('unconfirmed'));
  expect((globalThis as any).panelQueues.get(dev).list).toEqual([]);
  expect(await finish(db, dev, id, { ok: true, result: {} })).toBe(true);
  expect((await changeState(db, id))!.state).toBe('done');
  await finish(db, dev, id, { ok: false, code: 'busy' });
  expect(await result(id)).toBe('done'); // what is known stays
});

test('the panel restarts in the middle of a change', async () => {
  const id = await remove();
  delete (globalThis as { panelQueues?: unknown }).panelQueues;
  await closeOpenEntries(db);
  expect((await changeState(db, id))!.state).toBe('unconfirmed');
  expect(await finish(db, dev, id, { ok: true, result: {} })).toBe(true);
  expect((await changeState(db, id))!.state).toBe('done');
});

test('an answer that makes no sense does not count as done or refused', async () => {
  const id = await remove();
  await finish(db, dev, id, { ok: true });
  expect((await changeState(db, id))!.state).toBe('unconfirmed');
});

test('the history: newest first, by page and server, with the email of that day', async () => {
  const first = await remove();
  await remove(prod, { id: 'user-1', email: 'alice.new@example.com' });
  const all = await listHistory(db, { limit: 10 });
  expect(all.map(({ actor, action }) => `${actor} ${action}`)).toEqual([
    'alice.new@example.com person.remove', 'alice@example.com person.remove',
    'alice@example.com server.join', 'alice@example.com join_code.create', 'alice@example.com server.join', 'alice@example.com join_code.create',
  ]);
  expect(all.map((e) => e.result)).toEqual([null, null, 'done', 'done', 'done', 'done']);
  expect((await listHistory(db, { limit: 10, server: dev })).map((e) => e.server)).toEqual(['dev', 'dev']);
  expect((await listHistory(db, { limit: 2, before: all[1].id })).map((e) => e.id)).toEqual([all[2].id, all[3].id]);
  expect(await result(first)).toBeNull();
});

test('entries are kept for 12 months', async () => {
  const now = new Date('2026-12-30T12:00:00Z');
  await db.query('DELETE FROM audit_log', []);
  for (const days of [364, 366]) await db.query('INSERT INTO audit_log (at, actor, action) VALUES ($1, $2, $3)', [new Date(now.getTime() - days * 86_400_000), 'a', `${days}`]);
  await forgetOldEntries(db, now);
  expect((await listHistory(db, { limit: 5 })).map((e) => e.action)).toEqual(['364']);
});
