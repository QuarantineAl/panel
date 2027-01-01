// The actions of the servers page, as the browser calls them.
import { expect, test, vi } from 'vitest';
import { connectGitHub } from '../app/servers/actions.ts';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../lib/db.ts', () => ({ getDb: () => ({}) }));
vi.mock('../lib/identity.ts', () => ({ confirmAdmin: async () => ({ id: 'user-1', email: null }), verifyAdmin: vi.fn() }));
const state = vi.hoisted(() => ({ now: 'none' }));
vi.mock('../lib/github.ts', async (original) => ({ ...await original<object>(), startConnect: async () => ({ action: 'a', manifest: '{}' }), connection: async () => ({ state: state.now }) }));

test('an old page makes no second app for the panel', async () => {
  expect(await connectGitHub('QualiSoft')).toHaveProperty('manifest');
  for (state.now of ['created', 'ready']) expect(await connectGitHub('QualiSoft')).toEqual({ problem: 'panel_connected' });
});
