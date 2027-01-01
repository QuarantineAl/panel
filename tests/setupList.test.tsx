// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { SetupList } from '../components/SetupList.tsx';
import type { FirstSetup } from '../lib/setup.ts';
import { stateView } from '../lib/view.ts';
import { NOW, report } from './helpers/report.ts';

vi.mock('next/link', () => ({ default: ({ children, ...props }: object & { children: unknown }) => <a {...props}>{children as string}</a> }));
const actions = vi.hoisted(() => ({ connectServer: vi.fn(), saveFiles: vi.fn(async () => ({ id: 'x' })), connectGitHub: vi.fn(), checkGitHub: vi.fn(), change: vi.fn(), repeat: vi.fn() }));
vi.mock('../app/setup/actions.ts', () => actions);
vi.mock('../app/servers/actions.ts', () => actions);
vi.mock('../app/people/actions.ts', () => actions);
vi.mock('../app/components/actions.ts', () => actions);
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const FIRST = { git: 'local', app: '', repository: '', email: false, backup: { state: 'off', last: '', public_key: '' }, job: null, installUrl: null, panel: { state: 'none', repository: null, installUrl: null, possible: true }, save: null } as FirstSetup;
const [server] = stateView([{
  id: 'one', environment: 'prod', domain: 'example.test', joinedAt: NOW, lastSeenAt: NOW, reachable: true, problem: null,
  report: { ...report(), access: 'manage', operations: ['setup.get'] }, reportedAt: NOW, since: {}, runnerLastUp: {},
}], NOW).servers;
const READY = { state: 'ready', repository: 'QualiSoft/platform', installUrl: null, possible: true } as const;
async function show(setup: FirstSetup | null, { over = {}, servers = 1, problem = undefined as string | undefined } = {}) {
  const ask = vi.fn(async () => Response.json({ setup }));
  vi.stubGlobal('fetch', ask);
  await act(async () => { render(<SetupList server={{ ...server, ...over }} servers={servers} org="Example" now={NOW.getTime()} problem={problem} />); });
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
  await act(async () => { render(<SetupList server={server} servers={1} org="Example" now={NOW.getTime()} />); });
  expect(document.body.textContent).toBe('');
});

// --- connecting GitHub ---------------------------------------------------------
const CAN = { operations: ['setup.get', 'github.create', 'github.connect', 'deploy.pending'] };
const step = (name: string) => screen.getByRole('listitem', { name: new RegExp(`^${name}`) });
const press = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })); }); };

test('the form on GitHub is filled in, for the organization that was typed', async () => {
  await show(FIRST, { over: CAN });
  await press('Connect GitHub');
  expect((screen.getByRole('button', { name: 'Connect prod' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('link', { name: /Create it on GitHub/ })).toBeNull();
  fireEvent.change(screen.getByLabelText('Your organization on GitHub'), { target: { value: 'QualiSoft' } });
  const link = new URL(screen.getByRole('link', { name: /Create it on GitHub/ }).getAttribute('href')!);
  expect(link.origin + link.pathname).toBe('https://github.com/new');
  expect(Object.fromEntries(link.searchParams)).toMatchObject({ owner: 'QualiSoft', name: 'platform', visibility: 'private', template_owner: 'QuarantineAl', template_name: 'platform-starter' });
  actions.connectServer.mockResolvedValue({ problem: 'not_allowed' });
  await press('Connect prod');
  expect(actions.connectServer).toHaveBeenCalledWith('one', 'QualiSoft');
  expect(screen.getByRole('alert').textContent).toContain('not a panel admin');
});

test('back after closing the browser: goes on where the server is', async () => {
  await show({ ...FIRST, git: 'app', app: 'server-prod', installUrl: 'https://github.com/apps/server-prod/installations/new' }, { over: CAN });
  expect(within(step('Connect this server')).getByRole('link', { name: 'Install it on GitHub' }).getAttribute('href')).toContain('/apps/server-prod/');
  expect(screen.queryByLabelText('Your organization on GitHub')).toBeNull();
  cleanup();
  await show({ ...FIRST, git: 'connected', repository: 'QualiSoft/platform' }, { over: CAN });
  expect(step('Create the repository').textContent).toContain('Done');
  expect(step('Connect this server').textContent).toContain('Done');
  expect(step('Connect the panel').textContent).not.toContain('Done');
  await press('Connect the panel');
  expect(actions.connectGitHub).toHaveBeenCalledWith('QualiSoft'); // not asked again
});

test('connecting this server: its steps, and why it stopped', async () => {
  const job = { name: 'github.connect', state: 'running', step: 'repository', error: '' } as const;
  await show({ ...FIRST, git: 'app', app: 'a', installUrl: 'https://github.example/install', job }, { over: CAN });
  expect(step('Connect this server').textContent).toContain('Reading the repository');
  cleanup();
  await show({ ...FIRST, git: 'app', app: 'a', installUrl: 'https://github.example/install', job: { ...job, state: 'failed', error: 'the repository is public. Make it private on GitHub first' } }, { over: CAN });
  expect(screen.getByRole('alert').textContent).toContain('The repository is public');
  actions.change.mockResolvedValue({ refused: 'busy' });
  await press('Check again');
  expect(actions.change).toHaveBeenCalledWith('one', 'github.connect', {}, undefined);
});

test('all three are done: the first save starts by itself, once', async () => {
  await show({ ...FIRST, git: 'connected', repository: 'QualiSoft/platform', panel: READY }, { over: CAN });
  expect(actions.saveFiles).toHaveBeenCalledExactlyOnceWith('one');
});

test('a first save that runs or failed does not start again by itself', async () => {
  const save = { id: 'c', app: 'panel', action: 'first-save', version: '', askedAt: NOW.toISOString(), finishedAt: null, result: null, failedStep: null, steps: [{ name: 'allow', state: 'running', startedAt: null }], url: null, log: [], silent: false, undo: null, again: false, program: null, standing: null } as NonNullable<FirstSetup['save']>;
  const here = { ...FIRST, git: 'connected', repository: 'QualiSoft/platform', panel: READY } as FirstSetup;
  await show({ ...here, save }, { over: CAN });
  expect(screen.getByText('Saving the files of this server')).toBeTruthy();
  cleanup();
  await show({ ...here, save: { ...save, result: 'failed', failedStep: 'write', finishedAt: NOW.toISOString(), log: ['ERROR: settings.env has something that looks like a secret'] } }, { over: CAN });
  expect(screen.getByRole('alert').textContent).toContain('looks like a secret');
  expect(actions.saveFiles).not.toHaveBeenCalled();
  await press('Try again');
  expect(actions.saveFiles).toHaveBeenCalledOnce();
  cleanup();
  await show({ ...here, save: { ...save, result: 'failed', failedStep: 'deploy', finishedAt: NOW.toISOString(), again: true } }, { over: CAN });
  await press('Try again');
  expect(actions.repeat).toHaveBeenCalledWith('one');
});

test.each([
  ['github_code', 'Start again'], ['github_owner', 'another organization'], ['github_down', 'did not answer'], ['already_connected', 'already connected'], ['not_created', 'Start again'], ['many_repositories', 'only your platform repository'],
])('back from GitHub with a problem: %s', async (problem, text) => {
  await show(FIRST, { over: CAN, problem });
  expect(screen.getByRole('alert').textContent).toContain(text);
});

test('a server that only lets the panel look says how to allow it', async () => {
  await show(FIRST, { over: { ...CAN, access: 'view' } });
  expect(screen.queryByRole('button', { name: 'Connect GitHub' })).toBeNull();
  expect(row('GitHub').textContent).toContain('quarantine panel access manage');
});
