// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Door } from '../components/Door.tsx';
import { Panel } from '../components/Panel.tsx';
import { Servers } from '../components/Servers.tsx';
import type { Connection } from '../lib/github.ts';
import type { ServerView } from '../lib/servers.ts';
import { stateView, type StateView } from '../lib/view.ts';
import { component, container, NOW, report } from './helpers/report.ts';

const actions = vi.hoisted(() => ({ newJoinCode: vi.fn(), addServer: vi.fn(), removeServer: vi.fn(), connectGitHub: vi.fn(), checkGitHub: vi.fn(), disconnectGitHub: vi.fn() }));
vi.mock('../app/servers/actions.ts', () => actions);
const components = vi.hoisted(() => ({ changeComponent: vi.fn(), stop: vi.fn(), repeat: vi.fn() }));
vi.mock('../app/components/actions.ts', () => components);
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const server = (over: Partial<ServerView> = {}): ServerView => ({
  id: 'one', environment: 'dev', domain: 'dev.example.test', joinedAt: NOW, lastSeenAt: NOW, reachable: true, problem: null, report: report(), reportedAt: NOW, since: {}, runnerLastUp: {}, ...over,
});
const state = (...servers: ServerView[]) => stateView(servers, NOW);
const show = (initial: StateView) => render(<Panel initial={initial} org="Example" logo={null} />);
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const node = (name: RegExp) => screen.getByRole('button', { name });

let answer: () => Promise<Response>;
beforeEach(() => {
  vi.useFakeTimers();
  answer = async () => Response.json(state(server()));
  vi.stubGlobal('fetch', vi.fn(() => answer()));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

test('without the role: no access, and no data', () => {
  render(<Door reason="no-role" />);
  expect(title()).toBe("You don't have access");
  expect(document.body.textContent).not.toContain('example.test');
});

describe('the map', () => {
  test('says what needs attention', () => {
    show(state(server({ since: { 'uptime-kuma': new Date(NOW.getTime() - 12 * 60_000) } })));
    expect(title()).toBe('1 of 2 components on dev needs attention');
    expect(node(/^Postgres/).dataset.s).toBe('running');
    fireEvent.click(node(/^Uptime Kuma Needs attention/));
    const details = screen.getByRole('complementary');
    expect(details.textContent).toContain('Needs attention for 12 min');
    expect(details.textContent).toContain('uptime-kuma is unhealthy');
    expect(within(details).getByText('quarantine app remove uptime-kuma')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(details.textContent).toContain('This server');
  });
  test("GitHub's answer shows on the server it is about, and once", async () => {
    const both = [server({ id: 'p', environment: 'prod' }), server()].map((one) => ({ ...one, report: { ...report(), access: 'manage' as const, operations: ['setup.get', 'github.create'] } }));
    const setup = { git: 'local', app: '', repository: '', email: false, backup: { state: 'off', last: '', public_key: '' }, job: null, installUrl: null, panel: { state: 'none', repository: null, installUrl: null, possible: true }, save: null, mail: null, aside: [], recipient: '' };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.startsWith('/api/setup') ? { setup } : state(...both))));
    history.replaceState(null, '', '/?server=dev&github=github_owner');
    render(<Panel initial={state(...both)} org="Example" logo={null} wanted="dev" problem="github_owner" />);
    await pass(0);
    expect(screen.getByText(/another organization/)).toBeTruthy();
    expect(location.search).toBe('?server=dev');
    for (const name of ['prod', 'dev']) {
      fireEvent.click(within(screen.getByRole('group', { name: 'Server' })).getByRole('button', { name: new RegExp(name) }));
      await pass(0);
      expect(screen.queryByText(/another organization/)).toBeNull();
    }
  });
  test('a component that is off shows how to turn it on', () => {
    show(state(server()));
    fireEvent.click(node(/^n8n/));
    expect(screen.getByText('quarantine app add n8n')).toBeTruthy();
  });
  test('a hostile or endless title is only text', () => {
    const r = report();
    r.components = [component([container()], { name: 'a', title: '<img src=x onerror=alert(1)>' }), component([container()], { name: 'b', title: 'long '.repeat(80) })];
    show(state(server({ report: r })));
    expect(document.querySelector('img')).toBeNull();
    expect(node(/^<img src=x/)).toBeTruthy();
    fireEvent.click(node(/^long/));
    expect(document.querySelector('img')).toBeNull();
  });
  test('two servers: switch between them; the chosen component stays when both have it', () => {
    const other = report();
    other.components[0].containers[0].health = 'unhealthy';
    show(state(server({ id: 'p', environment: 'prod', domain: 'example.test', report: other }), server()));
    expect(title()).toContain('prod');
    fireEvent.click(node(/^Postgres Needs attention/));
    fireEvent.click(node(/^dev/));
    expect(title()).toContain('dev');
    expect(node(/^Postgres Running/).getAttribute('aria-pressed')).toBe('true');
  });
  test('the table has the same', () => {
    show(state(server()));
    fireEvent.click(node(/^Table$/));
    expect(screen.getAllByRole('row')).toHaveLength(4);
    fireEvent.click(node(/^n8n/));
    expect(screen.getByText('quarantine app add n8n')).toBeTruthy();
  });
});

test('starting is not running yet, and nothing at all is not everything', () => {
  const r = report();
  r.components = [component([container({ health: 'starting' })])];
  show(state(server({ report: r })));
  expect(title()).toBe('1 of 1 components on dev is starting');
  cleanup();
  show(state(server({ report: null })));
  expect(title()).toBe('Waiting for dev');
});

describe('when the state is not known', () => {
  const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);
  const isGrey = () => document.querySelector('main')!.classList.contains('gone');
  test('a server that went silent', () => {
    show(state(server({ reachable: false, lastSeenAt: minutesAgo(4), reportedAt: minutesAgo(4) })));
    expect(title()).toBe('dev is not reachable');
    expect(screen.getByRole('alert').textContent).toContain('Nothing heard for 4 min');
    expect(isGrey()).toBe(true);
  });
  test.each(['unreadable', 'unavailable'] as const)('a status that is %s', (problem) => {
    show(state(server({ problem, reportedAt: minutesAgo(2) })));
    expect(screen.getByRole('alert').textContent).toContain("This server's status can't be read");
    expect(isGrey()).toBe(true);
  });
  test('a server that never reported', () => {
    show(state(server({ reachable: false, lastSeenAt: null, report: null, reportedAt: null })));
    expect(title()).toBe('Waiting for dev');
  });
  test('no servers: how to add one', () => {
    show(state());
    expect(screen.getByRole('link', { name: 'Add a server' }).getAttribute('href')).toBe('/servers');
  });
});

describe('staying up to date', () => {
  test('an old page that comes back is asked for again at once, and not trusted', async () => {
    answer = async () => { throw new TypeError('network'); };
    show(state(server()));
    await pass(0);
    expect(title()).toBe('dev, as it was');
  });
  test('every 5 seconds', async () => {
    show(state(server()));
    const better = report();
    better.components[1].containers[0].health = 'healthy';
    answer = async () => Response.json(state(server({ report: better })));
    await pass(5_000);
    expect(title()).toBe('Everything on dev is running');
  });
  test('three failures: says so and stops claiming; recovers', async () => {
    show(state(server()));
    answer = async () => { throw new TypeError('network'); };
    await pass(10_000);
    expect(screen.queryByRole('alert')).toBeNull();
    await pass(5_000);
    expect(screen.getByRole('alert').textContent).toMatch(/^Connection lost, showing the state from 15 s ago/);
    expect(title()).toBe('dev, as it was');
    answer = async () => Response.json(state(server()));
    await pass(5_000);
    expect(screen.queryByRole('alert')).toBeNull();
  });
  test.each([['a 401', { status: 401, type: 'default' }], ['the way to the login page', { status: 0, type: 'opaqueredirect' }]])('%s: the session ended', async (_name, reply) => {
    show(state(server()));
    answer = async () => reply as Response;
    await pass(5_000);
    expect(screen.getByRole('alert').textContent).toContain('Your session ended');
    expect(screen.getByRole('link', { name: 'Sign in again' })).toBeTruthy();
    answer = async () => Response.json(state(server()));
    await pass(60_000);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('servers page', () => {
  const NOT_YET: Connection = { state: 'none', repository: null, installUrl: null, possible: true };
  const page = (servers: object[] = [], github = NOT_YET, problem?: string) => render(<Servers github={github} problem={problem} servers={servers as never} now={NOW.toISOString()} panelUrl="https://panel.example.test" org="Example" logo={null} />);
  test('makes a code, with the exact commands', async () => {
    actions.newJoinCode.mockResolvedValue('ABCD-EFGH-JKLM-NPQR');
    page();
    fireEvent.click(node(/^Make a join code/));
    await pass(0);
    for (const text of ['quarantine panel install', 'quarantine panel join https://panel.example.test', 'ABCD-EFGH-JKLM-NPQR']) expect(screen.getByText(text)).toBeTruthy();
  });
  const PROD = { id: 'p', environment: 'prod', domain: 'example.test', reachable: true, lastSeenAt: NOW.toISOString() };
  const DEV = { ...PROD, id: 'd', environment: 'dev', domain: 'dev.example.test' };
  const address = () => screen.getByLabelText('Its address') as HTMLInputElement;
  test('a second server: the command, and the code beside it', async () => {
    actions.addServer.mockResolvedValue({ command: 'curl … --join https://panel.example.test', code: 'ABCD-EFGH-JKLM-NPQR' });
    const { rerender } = page([PROD]);
    expect(address().value).toBe('dev.example.test');
    fireEvent.change(address(), { target: { value: 'test.example.test' } });
    fireEvent.click(node(/^Show the command/));
    await pass(0);
    expect(actions.addServer).toHaveBeenCalledWith('test.example.test');
    expect(screen.getByText('curl … --join https://panel.example.test')).toBeTruthy();
    expect(screen.getByText('ABCD-EFGH-JKLM-NPQR')).toBeTruthy();
    fireEvent.click(node(/^Make a new code/));
    await pass(0);
    expect(actions.addServer).toHaveBeenCalledTimes(2);
    rerender(<Servers github={NOT_YET} servers={[PROD, DEV] as never} now={NOW.toISOString()} panelUrl="https://panel.example.test" org="Example" logo={null} />);
    expect(screen.getByRole('link', { name: 'Finish setting up dev' }).getAttribute('href')).toBe('/?server=dev');
    expect(screen.queryByText('ABCD-EFGH-JKLM-NPQR')).toBeNull();
  });
  test.each([['name_taken', 'already has a dev server'], ['address_taken', 'another server'], ['bad_address', 'looks like'], ['too_old', '1.41.0'], ['not_reachable', 'prod']])('a second server, refused: %s', async (problem, text) => {
    actions.addServer.mockResolvedValue({ problem });
    page([PROD]);
    fireEvent.click(node(/^Show the command/));
    await pass(0);
    expect(screen.getByRole('alert').textContent).toContain(text);
  });
  test('a second server, and the panel did not answer: does not blame the role', async () => {
    actions.addServer.mockRejectedValue(new Error('offline'));
    page([PROD]);
    fireEvent.click(node(/^Show the command/));
    await pass(0);
    expect(screen.getByRole('alert').textContent).toContain('Check your connection');
  });
  test('a dev server that stopped while it joined can get another code', async () => {
    const half = { ...DEV, reachable: false, lastSeenAt: null };
    page([PROD, half]);
    expect(address()).toBeTruthy();
    cleanup();
    actions.addServer.mockResolvedValue({ command: 'curl …', code: 'ABCD-EFGH-JKLM-NPQR' });
    const { rerender } = page([PROD]);
    fireEvent.click(node(/^Show the command/));
    await pass(0);
    rerender(<Servers github={NOT_YET} servers={[PROD, half] as never} now={NOW.toISOString()} panelUrl="https://panel.example.test" org="Example" logo={null} />);
    expect(screen.queryByText('dev has joined')).toBeNull();
    expect(node(/^Make a new code/)).toBeTruthy();
  });
  test('no second server to add: dev is there, or prod is not', () => {
    page([PROD, DEV]);
    expect(screen.queryByLabelText('Its address')).toBeNull();
    cleanup();
    page([DEV]);
    expect(screen.queryByLabelText('Its address')).toBeNull();
    expect(screen.getByText(/A prod server gets a panel of its own/)).toBeTruthy();
  });
  test('asks before it removes one', async () => {
    page([{ id: 'x', environment: 'dev', domain: 'dev.example.test', reachable: true, lastSeenAt: NOW.toISOString() }]);
    fireEvent.click(node(/^Remove dev/));
    expect(actions.removeServer).not.toHaveBeenCalled();
    fireEvent.click(node(/^Remove dev/));
    await pass(0);
    expect(actions.removeServer).toHaveBeenCalledWith('x');
  });
  test('keeps itself fresh', async () => {
    page();
    await pass(5_000);
    expect(router.refresh).toHaveBeenCalled();
  });
  test('says when it failed', async () => {
    actions.newJoinCode.mockRejectedValue(new Error('nope'));
    page();
    fireEvent.click(node(/^Make a join code/));
    await pass(0);
    expect(screen.getByRole('alert').textContent).toContain('did not work');
  });
});
