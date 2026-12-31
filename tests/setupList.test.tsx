// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { SetupList } from '../components/SetupList.tsx';
import type { FirstSetup } from '../lib/setup.ts';
import { stateView } from '../lib/view.ts';
import { NOW, report } from './helpers/report.ts';

vi.mock('next/link', () => ({ default: ({ children, ...props }: object & { children: unknown }) => <a {...props}>{children as string}</a> }));
afterEach(cleanup);

const FIRST = { git: 'local', app: '', repository: '', email: false, backup: { state: 'off', last: '', public_key: '' }, job: null } as FirstSetup;
const [server] = stateView([{
  id: 'one', environment: 'prod', domain: 'example.test', joinedAt: NOW, lastSeenAt: NOW, reachable: true, problem: null,
  report: { ...report(), access: 'manage', operations: ['setup.get'] }, reportedAt: NOW, since: {}, runnerLastUp: {},
}], NOW).servers;
async function show(setup: FirstSetup | null, { over = {}, servers = 1 } = {}) {
  const ask = vi.fn(async () => Response.json({ setup }));
  vi.stubGlobal('fetch', ask);
  await act(async () => { render(<SetupList server={{ ...server, ...over }} servers={servers} org="Example" />); });
  return ask;
}
const row = (name: string) => screen.getByRole('listitem', { name: new RegExp(`^${name}`) });

test('the first day: what is done, what is next, and where the settings are', async () => {
  await show(FIRST);
  expect(screen.getByRole('heading', { name: 'Finish setting up Example' })).toBeTruthy();
  expect(row('Server').textContent).toContain('Done');
  expect(row('GitHub').textContent).toContain('This server has the only copy of its settings');
  for (const name of ['GitHub', 'Email', 'Backups']) expect(within(row(name)).getByRole('link').getAttribute('href')).toMatch(/^https:\/\//);
  expect(within(row('Second server')).getByRole('link').getAttribute('href')).toBe('/servers');
});

test('what is done has no button any more', async () => {
  await show({ ...FIRST, git: 'saved', repository: 'QualiSoft/platform', email: true, backup: { state: 'on', last: '2026-12-31T02:00:00Z', public_key: '' } }, { servers: 2 });
  expect(row('GitHub').textContent).toContain('QualiSoft/platform');
  expect(document.body.textContent).not.toContain('only copy');
  for (const name of ['GitHub', 'Email', 'Backups', 'Second server']) expect(within(row(name)).queryByRole('link')).toBeNull();
});

test('says what the panel may do here, and how to lower it', async () => {
  await show(FIRST);
  expect(screen.getByText('sudo quarantine panel access view')).toBeTruthy();
  cleanup();
  await show(FIRST, { over: { access: 'view' } });
  expect(screen.queryByText('sudo quarantine panel access view')).toBeNull();
});

test('no list and no error: not a new server, an older one, a lost connection', async () => {
  await show(null);
  expect(document.body.textContent).toBe('');
  expect(await show(FIRST, { over: { operations: [] } })).not.toHaveBeenCalled();
  expect(await show(FIRST, { over: { reachable: false } })).not.toHaveBeenCalled();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
  await act(async () => { render(<SetupList server={server} servers={1} org="Example" />); });
  expect(document.body.textContent).toBe('');
});
