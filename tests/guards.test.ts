// Every page, action and route checks the login itself.
import { beforeEach, expect, test, vi } from 'vitest';

const verifyAdmin = vi.hoisted(() => vi.fn());
const getDb = vi.hoisted(() => vi.fn(() => { throw new Error('touched the database'); }));
vi.mock('../lib/identity.ts', () => ({ verifyAdmin }));
vi.mock('../lib/db.ts', () => ({ getDb }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
beforeEach(() => { getDb.mockClear(); });

test.each(['no-login', 'no-role'])('%s gets nothing', async (reason) => {
  verifyAdmin.mockResolvedValue(reason);
  const { GET } = await import('../app/api/state/route.ts');
  expect((await GET(new Request('http://panel/api/state'))).status).toBe(reason === 'no-login' ? 401 : 403);
  const asked = new Request('http://panel/x', { method: 'POST', body: '{}' });
  const params = { params: Promise.resolve({ id: '0b6e2c1a-1111-4222-8333-444455556666' }) };
  for (const answer of [
    (await import('../app/api/history/route.ts')).GET(new Request('http://panel/api/history')),
    (await import('../app/api/people/route.ts')).POST(asked),
    (await import('../app/api/settings/route.ts')).GET(new Request('http://panel/api/settings')),
    (await import('../app/api/programs/route.ts')).GET(new Request('http://panel/api/programs')),
    (await import('../app/api/changes/[id]/route.ts')).GET(new Request('http://panel/x'), params),
  ]) expect((await answer).status).toBe(reason === 'no-login' ? 401 : 403);
  for (const page of [await import('../app/page.tsx'), await import('../app/servers/page.tsx'), await import('../app/people/page.tsx'), await import('../app/programs/page.tsx'), await import('../app/history/page.tsx')]) {
    expect((await page.default()).props).toEqual({ reason });
  }
  const { newJoinCode, removeServer } = await import('../app/servers/actions.ts');
  await expect(newJoinCode()).rejects.toThrow('not allowed');
  await expect(removeServer('0b6e2c1a-1111-4222-8333-444455556666')).rejects.toThrow('not allowed');
  expect(getDb).not.toHaveBeenCalled();
});
