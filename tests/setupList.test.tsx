// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { SetupList, useSetup } from '../components/SetupList.tsx';
import type { FirstSetup } from '../lib/setup.ts';
import { stateView } from '../lib/view.ts';
import { open, RECIPIENT } from '../scripts/fake-age.mjs';
import { NOW, report } from './helpers/report.ts';

vi.mock('next/link', () => ({ default: ({ children, ...props }: object & { children: unknown }) => <a {...props}>{children as string}</a> }));
const actions = vi.hoisted(() => ({ connectServer: vi.fn(), saveFiles: vi.fn(async () => ({ id: 'x' })), aside: vi.fn(async () => ({})), changeComponent: vi.fn(),  connectGitHub: vi.fn(), checkGitHub: vi.fn(async () => null as string | null), disconnectGitHub: vi.fn(async () => ({})), change: vi.fn(), repeat: vi.fn() }));
vi.mock('../app/setup/actions.ts', () => actions);
vi.mock('../app/servers/actions.ts', () => actions);
vi.mock('../app/people/actions.ts', () => actions);
vi.mock('../app/components/actions.ts', () => actions);
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const FIRST = { git: 'local', app: '', repository: '', email: false, backup: { state: 'off', last: '', public_key: '' }, job: null, installUrl: null, panel: { state: 'none', repository: null, installUrl: null, possible: true }, save: null, mail: null, aside: [], recipient: '' } as FirstSetup;
const [server] = stateView([{
  id: 'one', environment: 'prod', domain: 'example.test', joinedAt: NOW, lastSeenAt: NOW, reachable: true, problem: null,
  report: { ...report(), access: 'manage', operations: ['setup.get'] }, reportedAt: NOW, since: {}, runnerLastUp: {},
}], NOW).servers;
const OFF = server.components.map((c) => (c.always_on ? c : { ...c, lock: '' as const, state: 'off' as const, memory: c.name === 'n8n' ? 300 : 0 }));
const OWN = { ...OFF.find(({ name }) => name === 'n8n')!, name: 'booking', title: 'Booking', category: 'apps' as const, lock: 'own' as const };
const READY = { state: 'ready', repository: 'QualiSoft/platform', installUrl: null, possible: true } as const;
const select = vi.fn();
// As the page does it.
function List(props: Omit<Parameters<typeof SetupList>[0], 'state' | 'onSelect'>) {
  return <SetupList {...props} state={useSetup(props.server)} onSelect={select} />;
}
async function show(setup: FirstSetup | null, { over = {}, servers = 1, problem = undefined as string | undefined } = {}) {
  const ask = vi.fn(async () => Response.json({ setup }));
  vi.stubGlobal('fetch', ask);
  await act(async () => { render(<List server={{ ...server, ...over }} servers={servers} org="Example" now={NOW.getTime()} problem={problem} />); });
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
  await show({ ...FIRST, git: 'saved', repository: 'QualiSoft/platform', email: true, backup: { state: 'on', last: '2026-12-30T10:00:00Z', public_key: '' } }, { servers: 2, over: { components: OFF } });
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
  await act(async () => { render(<List server={server} servers={1} org="Example" now={NOW.getTime()} />); });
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
  expect(actions.connectServer).toHaveBeenCalledWith('one', 'QualiSoft', '');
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

test('a second server goes into the repository that is there', async () => {
  await show({ ...FIRST, panel: READY }, { over: { ...CAN, environment: 'dev' }, servers: 2 });
  expect(screen.getByRole('heading', { name: 'Finish setting up dev' })).toBeTruthy();
  await press('Connect GitHub');
  expect(step('Create the repository').textContent).toContain('Done');
  expect(step('Create the repository').textContent).toContain('QualiSoft/platform');
  expect(step('Connect the panel').textContent).toContain('Done');
  expect(screen.queryByLabelText('Your organization on GitHub')).toBeNull();
  actions.connectServer.mockResolvedValue({ problem: 'not_allowed' });
  await press('Connect dev');
  expect(actions.connectServer).toHaveBeenCalledWith('one', 'QualiSoft', '');
  cleanup();
  await show({ ...FIRST, panel: READY, git: 'app', app: 'a', installUrl: 'https://github.example/install' }, { over: { ...CAN, environment: 'dev' }, servers: 2 });
  expect(step('Connect this server').textContent).toContain('on QualiSoft/platform only');
  await press('Start over');
  expect(screen.queryByLabelText('Your organization on GitHub')).toBeNull();
  await press('Connect dev');
  expect(actions.connectServer).toHaveBeenLastCalledWith('one', 'QualiSoft', 'a');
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
  ['github_code', 'Start again'], ['github_owner', 'another organization'], ['github_down', 'did not answer'], ['already_connected', 'already connected'], ['github_closed', 'within a week'], ['not_created', 'Start again'], ['many_repositories', 'only your platform repository'],
])('back from GitHub with a problem: %s', async (problem, text) => {
  await show(FIRST, { over: CAN, problem });
  expect(screen.getByRole('alert').textContent).toContain(text);
});

test('a server that only lets the panel look says how to allow it', async () => {
  await show(FIRST, { over: { ...CAN, access: 'view' } });
  expect(screen.queryByRole('button', { name: 'Connect GitHub' })).toBeNull();
  expect(screen.getByText('sudo quarantine panel access manage')).toBeTruthy();
});

// --- email, backups, apps, and what can wait -----------------------------------
const ALL = { operations: [...CAN.operations, 'smtp.test', 'backup.set'], components: OFF };
const SAVED = { ...FIRST, git: 'saved', repository: 'QualiSoft/platform', panel: READY, recipient: RECIPIENT } as FirstSetup;
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

test('email and apps wait for GitHub, backups do not', async () => {
  await show({ ...FIRST, recipient: RECIPIENT }, { over: ALL });
  expect(row('Email').textContent).toContain('Connect GitHub first');
  expect(row('First apps').textContent).toContain('Connect GitHub first');
  expect(screen.queryByRole('button', { name: 'Set up Email' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Set up Backups' })).toBeTruthy();
});

test('email: the password leaves the browser sealed, with the address beside it', async () => {
  await show(SAVED, { over: { ...ALL, environment: 'dev' } });
  await press('Set up Email');
  const save = () => screen.getByRole('button', { name: 'Test and save' }) as HTMLButtonElement;
  expect(save().disabled).toBe(true);
  type('Address of the mail server', 'smtp.example.com');
  type('Name to sign in', 'mailer');
  type('Password', 'hunter2-hunter2');
  type('Sender', 'hello');
  expect(save().disabled).toBe(true);
  expect(screen.getByText(/not an email address/)).toBeTruthy();
  type('Sender', 'hello@example.com');
  actions.changeComponent.mockResolvedValue({ id: 'c' });
  await press('Test and save');
  await vi.waitFor(() => expect(actions.changeComponent).toHaveBeenCalledOnce());
  const [id, asked] = actions.changeComponent.mock.calls[0];
  expect(id).toBe('one');
  expect(asked).toMatchObject({ action: 'email', app: 'zitadel', data: { values: { ZITADEL_SMTP_HOST: 'smtp.example.com', ZITADEL_SMTP_PORT: '587', ZITADEL_SMTP_NAME: 'Example' } } });
  expect(JSON.stringify(asked)).not.toContain('hunter2');
  expect(await open(asked.data.sealed)).toMatchObject({ app: 'zitadel', key: 'SMTP_PASSWORD', environment: 'dev', value: 'hunter2-hunter2' });
});

test('email: how it goes, why it failed, and a test message once it is on', async () => {
  const mail = { id: 'c', app: 'zitadel', action: 'email', version: '', askedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), result: 'failed', failedStep: 'allow', steps: [], url: null, log: ['ERROR: the mail server refused the name or the password'], silent: false, undo: null, again: false, program: null, standing: null } as NonNullable<FirstSetup['mail']>;
  await show({ ...SAVED, mail }, { over: { ...ALL, environment: 'dev' } });
  expect(screen.getByRole('alert').textContent).toContain('refused the name or the password');
  cleanup();
  await show({ ...SAVED, mail: { ...mail, result: null, finishedAt: null } }, { over: ALL });
  expect(screen.getByText('Setting up email')).toBeTruthy();
  cleanup();
  await show({ ...SAVED, email: true }, { over: ALL });
  actions.change.mockResolvedValue({ refused: 'mail_login' });
  await press('Send me a test message');
  expect(actions.change).toHaveBeenCalledWith('one', 'smtp.test', {}, undefined);
  expect(screen.getByRole('alert').textContent).toContain('refused the name or the password');
});

test('backups: the address leaves the browser sealed', async () => {
  await show(SAVED, { over: { ...ALL, environment: 'dev' } });
  await press('Set up Backups');
  const start = () => screen.getByRole('button', { name: 'Start backups' }) as HTMLButtonElement;
  type('Address', 'http://backup.example.com:8000/dev');
  expect(start().disabled).toBe(false);
  type('Name, if it asks for one', 'alice');
  type('Password', 'p$ss');
  expect(screen.getByText(/can be read on the way/)).toBeTruthy();
  actions.change.mockResolvedValue({ refused: 'bad_address' });
  await press('Start backups');
  await vi.waitFor(() => expect(actions.change).toHaveBeenCalledOnce());
  const [, op, args] = actions.change.mock.calls[0];
  expect(op).toBe('backup.set');
  expect(Object.keys(args)).toEqual(['sealed']);
  expect(await open(args.sealed)).toMatchObject({ app: 'backup', key: 'BACKUP_REPOSITORY', value: 'rest:http://alice:p%24ss@backup.example.com:8000/dev' });
  expect((await screen.findByRole('alert')).textContent).toContain('not the address');
});

test('backups: running, failed, waiting for the other side, and on', async () => {
  const job = { name: 'backup.set', state: 'running', step: 'storage', error: '' } as const;
  await show({ ...SAVED, job }, { over: ALL });
  expect(row('Backups').textContent).toContain('Trying the storage');
  cleanup();
  await show({ ...SAVED, job: { ...job, state: 'failed', error: 'the storage did not work: 401 Unauthorized' } }, { over: ALL });
  expect(screen.getByRole('alert').textContent).toContain('401 Unauthorized');
  cleanup();
  await show({ ...SAVED, backup: { state: 'waiting', last: '', public_key: 'ssh-ed25519 AAAA quarantine-backup-prod' } }, { over: ALL });
  expect(screen.getByText('ssh-ed25519 AAAA quarantine-backup-prod')).toBeTruthy();
  actions.change.mockResolvedValue({ refused: 'busy' });
  await press('I added it');
  expect(actions.change).toHaveBeenCalledWith('one', 'backup.set', {}, undefined);
  cleanup();
  await show({ ...SAVED, backup: { state: 'on', last: '', public_key: '' }, job: { ...job, state: 'failed', step: 'backup', error: 'upload failed' } }, { over: ALL });
  expect(screen.getByRole('alert').textContent).toContain('Upload failed');
  await press('Try again');
  expect(actions.change).toHaveBeenLastCalledWith('one', 'backup.set', {}, undefined);
  cleanup();
  await show({ ...SAVED, backup: { state: 'on', last: '2026-12-30T10:00:00Z', public_key: '' } }, { over: ALL });
  expect(row('Backups').textContent).toContain('The last one was 2 h ago');
});

test('first apps: what each needs, what is free, and the switch is the one on the map', async () => {
  await show(SAVED, { over: { ...ALL, components: [...OFF, OWN], host: { memory_total: 4e9, memory_available: 1.9e9, disk_total: 1, disk_available: 1 } } });
  await press('Choose First apps');
  expect(row('First apps').textContent).toContain('1.9 GB of memory is free');
  expect(screen.queryByRole('button', { name: /^Booking/ })).toBeNull(); // one of their own, which its own deploys turn on
  const app = screen.getByRole('button', { name: /^n8n/ });
  expect(app.textContent).toContain('about 300 MB');
  fireEvent.click(app);
  expect(select).toHaveBeenCalledWith('n8n');
});

test('set aside and taken up again; GitHub has no such button', async () => {
  await show(SAVED, { over: ALL });
  for (const name of ['Email', 'Backups', 'First apps', 'Second server']) expect(screen.getByRole('button', { name: `Later: ${name}` })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Later: GitHub' })).toBeNull();
  await press('Later: Email');
  expect(actions.aside).toHaveBeenCalledWith('one', 'email', true);
  cleanup();
  await show({ ...SAVED, aside: ['email'] }, { over: ALL });
  expect(row('Email').textContent).toContain('Set aside');
  await press('Take up Email');
  expect(actions.aside).toHaveBeenLastCalledWith('one', 'email', false);
});

test('the list goes away when everything is done or set aside', async () => {
  await show({ ...SAVED, aside: ['email', 'backups', 'apps', 'server'] }, { over: ALL });
  expect(document.body.textContent).toBe('');
  cleanup();
  await show({ ...FIRST, aside: ['email', 'backups', 'apps', 'server'] }, { over: ALL });
  expect(row('GitHub')).toBeTruthy(); // that one can't wait
});

// --- what the review found -------------------------------------------------------
const SAVE = { id: 'c', app: 'panel', action: 'first-save', version: '', askedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), result: 'failed', failedStep: 'deploy', steps: [], url: null, log: ['ERROR: app stopped'], silent: false, undo: null, again: true, program: null, standing: null } as NonNullable<FirstSetup['save']>;

test('a bad answer does not end the asking, and the list stays', async () => {
  vi.useFakeTimers();
  try {
    const running = { setup: { ...FIRST, git: 'app', job: { name: 'github.connect', state: 'running', step: 'app', error: '' } } };
    const ask = vi.fn(async () => Response.json(running));
    vi.stubGlobal('fetch', ask);
    await act(async () => { render(<List server={{ ...server, ...CAN }} servers={1} org="Example" now={NOW.getTime()} />); });
    ask.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response(null, { status: 503 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(4_500); });
    expect(ask).toHaveBeenCalledTimes(3);
    expect(row('GitHub')).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500); });
    expect(ask).toHaveBeenCalledTimes(4);
  } finally { vi.useRealTimers(); }
});

test('asks slowly when nothing runs, and not at all about a server that is not new', async () => {
  vi.useFakeTimers();
  try {
    const ask = await show(FIRST);
    await act(async () => { await vi.advanceTimersByTimeAsync(16_000); });
    expect(ask).toHaveBeenCalledTimes(2);
    cleanup();
    const other = await show(null);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(other).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

test("one server's answer never shows on another", async () => {
  let answer = (_: Response) => {};
  const ask = vi.fn(async (url: string) => (url.includes('one') ? new Promise<Response>((resolve) => { answer = resolve; }) : Response.json({ setup: null })));
  vi.stubGlobal('fetch', ask);
  const list = (id: string) => <List server={{ ...server, id }} servers={1} org="Example" now={NOW.getTime()} />;
  const page = render(list('one'));
  await act(async () => { page.rerender(list('two')); });
  await act(async () => { answer(Response.json({ setup: FIRST })); });
  expect(document.body.textContent).toBe('');
});

test('a first deploy that runs or failed is not done, even if git has the files', async () => {
  await show({ ...SAVED, save: SAVE }, { over: ALL });
  expect(row('GitHub').textContent).not.toContain('Done. ');
  expect(row('GitHub').textContent).toContain('app stopped');
  await press('Try again');
  expect(actions.repeat).toHaveBeenCalledWith('one');
  cleanup();
  await show({ ...SAVED, save: { ...SAVE, result: null, finishedAt: null, again: false } }, { over: ALL });
  expect(screen.getByText('Saving the files of this server')).toBeTruthy();
  cleanup();
  await show({ ...SAVED, save: { ...SAVE, result: 'done', again: false } }, { over: ALL });
  expect(screen.queryByText('Connect this server')).toBeNull();
});

test('try again looks first where the app is installed now', async () => {
  const here = { ...FIRST, git: 'connected', repository: 'QualiSoft/platform', panel: READY } as FirstSetup;
  actions.saveFiles.mockResolvedValueOnce({ refused: 'other_repository' } as never);
  await show(here, { over: CAN });
  expect(screen.getByRole('alert').textContent).toContain('another repository');
  actions.checkGitHub.mockResolvedValueOnce('many_repositories');
  await press('Try again');
  expect(actions.saveFiles).toHaveBeenCalledOnce();
  await press('Try again');
  expect(actions.saveFiles).toHaveBeenCalledTimes(2);
});

test("the panel's app is gone on GitHub: it can be disconnected right there", async () => {
  await show({ ...FIRST, git: 'connected', repository: 'QualiSoft/platform', panel: { ...READY, state: 'created', repository: null, installUrl: 'https://github.example/install' } }, { over: CAN });
  actions.checkGitHub.mockResolvedValueOnce('github_refused');
  await press('I installed it');
  expect(screen.getByRole('alert').textContent).toContain('disconnect it here');
  await press('Disconnect it');
  expect(actions.disconnectGitHub).toHaveBeenCalledOnce();
});

test('another change runs: says so, and can be pressed again', async () => {
  actions.saveFiles.mockResolvedValueOnce({ refused: 'busy' } as never);
  await show({ ...FIRST, git: 'connected', repository: 'QualiSoft/platform', panel: READY }, { over: CAN });
  expect(screen.getByRole('alert').textContent).toContain('Another change is running');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

test('the panel may only look: email and backups say how to go on', async () => {
  await show(SAVED, { over: { ...ALL, access: 'view' } });
  expect(screen.queryByRole('button', { name: 'Set up Email' })).toBeNull();
  expect(screen.getByText('sudo quarantine panel access manage')).toBeTruthy();
});

test('an app that is not the organization\'s own is not offered', async () => {
  await show({ ...FIRST, git: 'app', app: 'evil', installUrl: null, appProblem: 'foreign_app' }, { over: CAN });
  expect(screen.queryByRole('link', { name: 'Install it on GitHub' })).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('anyone can install');
  expect(screen.getByRole('button', { name: 'Start over' })).toBeTruthy();
});

test('no grey button without a reason: email and SFTP', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ setup: SAVED })));
  await act(async () => { render(<List server={{ ...server, ...ALL, environment: 'dev' }} servers={1} org="L'Artisan" now={NOW.getTime()} />); });
  await press('Set up Email');
  expect(screen.getByText(/or contain quotes/)).toBeTruthy();
  await press('Set up Backups');
  fireEvent.change(screen.getByLabelText('Kind of storage'), { target: { value: 'sftp' } });
  type('Address', 'backup.example.com:2222');
  type('User', 'a b');
  type('Folder', '~/backups');
  expect(screen.getByText(/without a port/)).toBeTruthy();
  expect(screen.getByText(/user's name/)).toBeTruthy();
  expect(screen.getByText(/A folder looks like/)).toBeTruthy();
});

// --- the small things from the review ----------------------------------------------
const MAIL = { ...SAVE, id: 'm', app: 'zitadel', action: 'email', failedStep: 'allow', again: false } as NonNullable<FirstSetup['mail']>;

test('Cancel closes a form that failed, and only that one', async () => {
  const job = { name: 'backup.set', state: 'failed', step: 'storage', error: 'no such host' } as const;
  await show({ ...SAVED, mail: MAIL, job }, { over: { ...ALL, environment: 'dev' } });
  const cancel = (name: string) => act(async () => { fireEvent.click(within(row(name)).getByRole('button', { name: 'Cancel' })); });
  await cancel('Email');
  expect(within(row('Email')).queryByLabelText('Port')).toBeNull();
  expect(within(row('Backups')).getByLabelText('Kind of storage')).toBeTruthy();
  await cancel('Backups');
  expect(within(row('Backups')).queryByLabelText('Kind of storage')).toBeNull();
  await press('Set up Email');
  expect(within(row('Email')).getByLabelText('Port')).toBeTruthy();
});

test('a test message that ended unclear does not point to GitHub', async () => {
  await show({ ...SAVED, email: true }, { over: ALL });
  actions.change.mockRejectedValueOnce(new Error('offline'));
  await press('Send me a test message');
  expect(screen.getByRole('alert').textContent).toContain("can't tell whether this worked");
  expect(screen.getByRole('alert').textContent).not.toContain('GitHub');
});

test('a panel without a key of its own says why it can not be connected', async () => {
  await show({ ...FIRST, git: 'connected', repository: 'QualiSoft/platform', panel: { state: 'none', repository: null, installUrl: null, possible: false } }, { over: CAN });
  expect(screen.queryByRole('button', { name: 'Connect the panel' })).toBeNull();
  expect(step('Connect the panel').textContent).toContain('PANEL_ENCRYPTION_KEY');
});

test('SFTP that let the server in, but the first backup failed: no key to add', async () => {
  const backup = { state: 'waiting', last: '', public_key: 'ssh-ed25519 AAAA' } as const;
  const job = { name: 'backup.set', state: 'failed', step: 'backup', error: 'no space left' } as const;
  await show({ ...SAVED, backup, job }, { over: ALL });
  expect(screen.queryByText('ssh-ed25519 AAAA')).toBeNull();
  expect(row('Backups').textContent).not.toContain("doesn't know this server");
  expect(screen.getByRole('alert').textContent).toContain('No space left');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  cleanup();
  await show({ ...SAVED, backup, job: { ...job, step: 'storage' } }, { over: ALL });
  expect(screen.getByText('ssh-ed25519 AAAA')).toBeTruthy();
});

test.each([
  ['the role is gone', () => actions.aside.mockResolvedValueOnce({ refused: 'no-role' } as never), 'not a panel admin'],
  ['no connection', () => actions.aside.mockRejectedValueOnce(new Error('offline')), "didn't answer"],
])('Later says why it did not work: %s', async (_, fail, text) => {
  await show(SAVED, { over: ALL });
  fail();
  await press('Later: Email');
  expect(within(row('Email')).getByRole('alert').textContent).toContain(text);
  await press('Later: Email');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('the keyboard stays in the row that was pressed', async () => {
  await show(FIRST, { over: CAN });
  await press('Connect GitHub');
  expect(document.activeElement).toBe(row('GitHub'));
  cleanup();
  await show(SAVED, { over: { ...ALL, environment: 'dev' } });
  await press('Choose First apps');
  expect(document.activeElement).toBe(row('First apps'));
  await press('Later: Second server');
  expect(document.activeElement).toBe(row('Second server'));
  await press('Set up Email');
  expect(document.activeElement).toBe(screen.getByLabelText('Address of the mail server'));
  cleanup();
  await show({ ...SAVED, aside: ['email'] }, { over: ALL });
  await press('Take up Email');
  expect(document.activeElement).toBe(row('Email'));
});

test('the list that is shown again gets the keyboard', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ setup: { ...SAVED, aside: ['email', 'backups', 'apps', 'server'] } })));
  const list = (reopened: boolean) => <List server={{ ...server, ...ALL }} servers={1} org="Example" now={NOW.getTime()} reopened={reopened} />;
  const page = render(list(false));
  await act(async () => {});
  await act(async () => { page.rerender(list(true)); });
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Finish setting up Example' }));
});

test("the browser's Back from GitHub: the button works again", async () => {
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
  await show({ ...FIRST, panel: READY }, { over: CAN });
  await press('Connect GitHub');
  actions.connectServer.mockResolvedValue({ action: 'https://github.example/new', manifest: '{}' });
  await press('Connect prod');
  const button = () => screen.getByRole('button', { name: 'Connect prod' }) as HTMLButtonElement;
  expect(submit).toHaveBeenCalledOnce();
  expect(button().disabled).toBe(true);
  await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
  expect(button().disabled).toBe(false);
  submit.mockRestore();
});

test('the page says which app it knew, so that no second one is made', async () => {
  await show({ ...FIRST, panel: READY, git: 'app', app: 'server-prod', installUrl: 'https://github.example/install' }, { over: CAN });
  await press('Start over');
  actions.connectServer.mockResolvedValue({ problem: 'app_changed' });
  await press('Connect prod');
  expect(actions.connectServer).toHaveBeenCalledWith('one', 'QualiSoft', 'server-prod');
  expect(screen.getByRole('alert').textContent).toContain('in the meantime');
});
