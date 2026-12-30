import { beforeEach, expect, test, vi } from 'vitest';
import type { Db } from '../lib/db.ts';
import { createJoinCode } from '../lib/servers.ts';
import { testDb } from './helpers/db.ts';
import { report } from './helpers/report.ts';

let db: Db;
vi.mock('../lib/db.ts', async (original) => ({ ...(await original<object>()), getDb: () => db }));
const { POST: join } = await import('../app/agent/v1/join/route.ts');
const { POST: status } = await import('../app/agent/v1/status/route.ts');
beforeEach(async () => { db = await testDb(); });

const post = (route: typeof join, body: unknown, token?: string) => route(new Request('http://panel/agent', {
  method: 'POST',
  headers: token ? { authorization: `Bearer ${token}` } : {},
  body: typeof body === 'string' ? body : JSON.stringify(body),
}));
const DEV = { environment: 'dev', domain: 'dev.example.test' };
const joined = async () => (await (await post(join, { code: await createJoinCode(db, 'admin', new Date()), ...DEV })).json()) as { id: string; token: string };

test('join', async () => {
  const code = await createJoinCode(db, 'admin', new Date());
  const ok = await post(join, { code, ...DEV });
  expect(ok.status).toBe(200);
  expect(ok.headers.get('cache-control')).toBe('no-store');
  expect(await ok.json()).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), token: expect.any(String) });
  expect((await post(join, { code, ...DEV })).status).toBe(403);
});
test.each([['not JSON', '{'], ['no code', DEV], ['a made-up environment', { code: 'x', environment: '<b>', domain: 'a.test' }], ['a made-up domain', { code: 'x', environment: 'dev', domain: 'a b' }]])(
  'join with %s is refused', async (_name, body) => { expect((await post(join, body)).status).toBe(400); });

test('status', async () => {
  const { token } = await joined();
  expect((await post(status, report(), token)).status).toBe(204);
  expect((await post(status, report())).status).toBe(401);
  expect((await post(status, report(), 'wrong')).status).toBe(401);
  expect((await post(status, { schema: 2 }, token)).status).toBe(422);
  expect((await post(status, '{', token)).status).toBe(422);
  expect((await post(status, `"${'x'.repeat(256 * 1024)}"`, token)).status).toBe(413);
});
