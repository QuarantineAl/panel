import { beforeEach, describe, expect, test } from 'vitest';
import { migrate, type Db } from '../lib/db.ts';
import { createJoinCode, joinServer, listServers, recordReport, revokeServer } from '../lib/servers.ts';
import { testDb } from './helpers/db.ts';
import { componentState } from '../lib/state.ts';
import { component, container, NOW, report } from './helpers/report.ts';

const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const DEV = { environment: 'dev', domain: 'dev.example.test' };
const PROD = { environment: 'prod', domain: 'example.test' };
let db: Db;
beforeEach(async () => { db = await testDb(); });

async function join(who = DEV, when = NOW) {
  return (await joinServer(db, { code: await createJoinCode(db, { id: 'admin', email: null }, when), ...who }, when))!;
}
const only = async (when: Date) => (await listServers(db, when))[0];

describe('joining', () => {
  test('a code works once', async () => {
    const code = await createJoinCode(db, { id: 'admin', email: null }, NOW);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/);
    const joined = await joinServer(db, { code, ...DEV }, at(1));
    expect(joined!.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await joinServer(db, { code, ...PROD }, at(2))).toBeNull();
    expect(await listServers(db, at(2))).toHaveLength(1);
  });
  test('and only for 15 minutes', async () => {
    const code = await createJoinCode(db, { id: 'admin', email: null }, NOW);
    expect(await joinServer(db, { code, ...DEV }, at(15 * 60))).toBeNull();
    expect(await joinServer(db, { code, ...DEV }, at(15 * 60 - 1))).not.toBeNull();
  });
  test('two at the same moment: one gets in', async () => {
    const code = await createJoinCode(db, { id: 'admin', email: null }, NOW);
    const both = await Promise.all([joinServer(db, { code, ...DEV }, NOW), joinServer(db, { code, ...PROD }, NOW)]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await listServers(db, NOW)).toHaveLength(1);
  });
  test('again: the same server, and the old token ends', async () => {
    const first = await join();
    const second = await join();
    expect(second.id).toBe(first.id);
    expect(await recordReport(db, first.token, report(), NOW)).toBe('unauthorized');
    expect(await recordReport(db, second.token, report(), NOW)).toBe('ok');
  });
  test('neither code nor token is stored', async () => {
    const code = await createJoinCode(db, { id: 'admin', email: null }, NOW);
    const { token } = (await joinServer(db, { code, ...DEV }, NOW))!;
    await recordReport(db, token, report(), NOW);
    const dump = JSON.stringify(await Promise.all(['servers', 'join_codes', 'component_states', 'audit_log'].map((t) => db.query(`SELECT * FROM ${t}`))));
    expect(dump).toContain('dev.example.test');
    expect(dump).not.toContain(code);
    expect(dump).not.toContain(token);
  });
  test('a removed server is refused and gone from the list; it can join again', async () => {
    const { id, token } = await join();
    await revokeServer(db, id, { id: 'admin', email: null }, NOW);
    expect(await recordReport(db, token, report(), NOW)).toBe('unauthorized');
    expect(await listServers(db, NOW)).toEqual([]);
    expect((await join()).id).toBe(id);
    expect(await listServers(db, NOW)).toHaveLength(1);
  });
  test('each step is in the audit log', async () => {
    const { id } = await join();
    await revokeServer(db, id, { id: 'admin', email: null }, NOW);
    await revokeServer(db, id, { id: 'admin', email: null }, NOW); // already gone: nothing happened
    expect(await db.query('SELECT actor, action, server_id FROM audit_log ORDER BY id')).toEqual([
      { actor: 'admin', action: 'join_code.create', server_id: null },
      { actor: 'admin', action: 'server.join', server_id: id },
      { actor: 'admin', action: 'server.remove', server_id: id },
    ]);
  });
});

describe('reports', () => {
  test('silence for 30 seconds: not reachable, by our clock', async () => {
    const { token } = await join();
    expect(await only(NOW)).toMatchObject({ reachable: false, lastSeenAt: null, report: null });
    const future = report();
    future.components[0].containers[0].started_at = '2099-01-01T00:00:00Z';
    await recordReport(db, token, future, NOW);
    expect(await only(at(30))).toMatchObject({ reachable: true, lastSeenAt: NOW, problem: null });
    expect((await only(at(31))).reachable).toBe(false);
  });
  test('one server that cannot be read does not disturb the other', async () => {
    const dev = await join();
    const prod = await join(PROD);
    await recordReport(db, dev.token, report(), NOW);
    expect(await recordReport(db, dev.token, { schema: 2 }, at(10))).toBe('unreadable');
    expect(await recordReport(db, prod.token, report(), at(10))).toBe('ok');
    const [first, second] = await listServers(db, at(10));
    expect(first).toMatchObject({ environment: 'prod', problem: null });
    expect(second).toMatchObject({ environment: 'dev', problem: 'unreadable', lastSeenAt: at(10), reportedAt: NOW });
    expect(second.report).toEqual(report());
    expect(await recordReport(db, dev.token, null, at(20))).toBe('unreadable');
  });
  test('a server that could not get its status', async () => {
    const { token } = await join();
    expect(await recordReport(db, token, { schema: 1, error: 'status_unavailable' }, NOW)).toBe('ok');
    expect(await only(NOW)).toMatchObject({ problem: 'unavailable', reachable: true });
    await recordReport(db, token, report(), at(10));
    expect((await only(at(10))).problem).toBeNull();
  });
  test('the server is who joined, whatever its report says', async () => {
    const { token } = await join();
    await recordReport(db, token, { ...report(), environment: 'prod', domain: 'example.test' }, NOW);
    expect(await only(NOW)).toMatchObject(DEV);
  });
  test('since: only for changes we saw', async () => {
    const { token } = await join();
    const healthy = report();
    healthy.components[1].containers[0].health = 'healthy';
    const since = async (body: unknown, seconds: number) => {
      await recordReport(db, token, body, at(seconds));
      return (await only(at(seconds))).since['uptime-kuma'];
    };
    expect(await since(healthy, 0)).toBeNull(); // the first one
    expect(await since(report(), 10)).toEqual(at(10));
    expect(await since(report(), 20)).toEqual(at(10));
    await recordReport(db, token, { schema: 1, error: 'status_unavailable' }, at(50));
    expect(await since(healthy, 81)).toBeNull(); // the last status was 61 s ago
    expect(await since(report(), 90)).toEqual(at(90));
    expect(await since(report(), 200)).toBeNull(); // could have changed twice meanwhile
  });
  test('a component that is gone is forgotten', async () => {
    const { token } = await join();
    await recordReport(db, token, report(), NOW);
    await recordReport(db, token, { ...report(), components: report().components.slice(0, 1) }, at(10));
    expect(Object.keys((await only(at(10))).since)).toEqual(['postgres']);
  });
  test('two components with one name do not break it', async () => {
    const { token } = await join();
    const twice = report();
    twice.components.push(twice.components[0]);
    expect(await recordReport(db, token, twice, NOW)).toBe('ok');
  });
});

test('migrations can run again', async () => {
  await join();
  await migrate(db);
  expect(await listServers(db, NOW)).toHaveLength(1);
});

test('a runner that crashes at every start needs attention after two minutes', async () => {
  const { token } = await join();
  const send = async (state: string, seconds: number) => {
    const r = report();
    r.components = [component([container({ service: 'runner', state, exit_code: 1, finished_at: at(seconds - 2).toISOString() })], { name: 'runner' })];
    expect(await recordReport(db, token, r, at(seconds))).toBe('ok');
    const [{ report: stored, runnerLastUp }] = await listServers(db, at(seconds));
    return componentState(stored!.components[0], at(seconds), runnerLastUp);
  };
  expect(await send('running', 0)).toBe('running');
  for (let s = 10; s <= 120; s += 10) expect(await send('restarting', s)).toBe('running');
  expect(await send('restarting', 130)).toBe('attention');
  expect(await send('running', 140)).toBe('running');
});
