// The actions of the setup list, as the browser calls them.
import { expect, test, vi } from 'vitest';
import { connectServer } from '../app/setup/actions.ts';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
const start = vi.hoisted(() => vi.fn());
vi.mock('../lib/setup.ts', () => ({ startServerApp: start, saveFirst: vi.fn(), setAside: vi.fn() }));

vi.mock('../lib/identity.ts', () => ({ confirmAdmin: async () => 'no-role' }));

test('connecting a server: not without the role', async () => {
  expect(await connectServer('0b6e2c1a-1111-4222-8333-444455556666', 'QualiSoft')).toEqual({ problem: 'not_allowed' });
  expect(start).not.toHaveBeenCalled();
});
