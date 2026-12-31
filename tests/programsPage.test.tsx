// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Programs } from '../components/Programs.tsx';
import type { ChangeView } from '../lib/components.ts';
import type { ServerView } from '../lib/servers.ts';
import { stateView } from '../lib/view.ts';
import { answerPeople, demoPeople, OPERATIONS } from '../scripts/fake-people.mjs';
import { component, container, NOW, report } from './helpers/report.ts';

const change = vi.hoisted(() => vi.fn());
vi.mock('../app/people/actions.ts', () => ({ change }));
const actions = vi.hoisted(() => ({ changeComponent: vi.fn(), stop: vi.fn(), repeat: vi.fn() }));
vi.mock('../app/components/actions.ts', () => actions);

const COMPONENTS = [component([container()], { name: 'billing', title: 'Billing' }), component([container()], { name: 'zitadel', title: 'Zitadel' })];
const server = (says: object = {}, over: Partial<ServerView> = {}): ServerView => ({
  id: 'one', environment: 'dev', domain: 'dev.example.test', joinedAt: NOW, lastSeenAt: NOW, reachable: true, problem: null,
  report: { ...report(), access: 'manage', operations: OPERATIONS, components: COMPONENTS, ...says } as never, reportedAt: NOW, since: {}, runnerLastUp: {}, ...over,
});
let world: ReturnType<typeof demoPeople>;
let servers: ServerView[];
let job: { connected: boolean; change: ChangeView | null };
let refused: string | null;
let last: Promise<any>;

beforeEach(() => {
  vi.useFakeTimers();
  world = demoPeople();
  servers = [server()];
  job = { connected: true, change: null };
  refused = null;
  for (const one of Object.values(actions)) one.mockReset().mockResolvedValue({});
  change.mockReset().mockImplementation(async (_server: string, op: string, args: any) => {
    last = answerPeople(world, 'manage', { op, id: `${change.mock.calls.length}`, args });
    return { id: 'c' };
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/state') return Response.json(stateView(servers, NOW));
    if (url.startsWith('/api/components')) return Response.json(job);
    if (url.startsWith('/api/pending')) return Response.json(world.pending);
    if (url.startsWith('/api/changes/')) {
      const reply = await last;
      return Response.json(reply.ok ? { state: 'done', result: reply.result } : { state: 'refused', code: reply.code });
    }
    if (refused) return Response.json({ refused });
    const read = async (op: string) => (await answerPeople(world, 'view', { op, args: {} })).result;
    return Response.json({ ...(await read('machine.list')), ...(await read('people.apps')) });
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function show() {
  render(<Programs initial={stateView(servers, NOW)} org="Example" logo={null} wanted="dev" />);
  await pass(50);
}
const list = () => within(screen.getByRole('region', { name: 'Programs' }));
const side = () => within(screen.getByRole('complementary', { name: 'Details' }));
const open = (name: RegExp) => fireEvent.click(list().getByRole('button', { name }));
const text = () => document.body.textContent!;
const said = () => screen.getByRole('complementary', { name: 'Details' }).textContent!;
const fill = (name: string, role = 'billing billing:access', user = 'billing') => {
  fireEvent.change(side().getByLabelText('Name'), { target: { value: name } });
  fireEvent.change(side().getByLabelText('What it may do'), { target: { value: role } });
  fireEvent.change(side().getByLabelText('Who uses it'), { target: { value: user } });
};
const add = (env = 'dev') => side().getByRole<HTMLButtonElement>('button', { name: `Add to ${env}` });
const adding = (over: Partial<ChangeView> = {}): ChangeView => ({
  id: 'x', app: 'billing', action: 'machine-add', version: '', askedAt: NOW.toISOString(), finishedAt: null, result: null, failedStep: null,
  steps: [{ name: 'allow', state: 'running', startedAt: null }], url: null, log: [], silent: false, undo: null, again: false, program: 'report-bot', standing: null, ...over,
});

test('the list: what each may do, and what stands out', async () => {
  await show();
  expect(list().getAllByRole('button').map((e) => e.querySelector('b')!.textContent)).toEqual(['invoice-export', 'old-import', 'quarantine-provisioner']);
  expect(list().getByRole('button', { name: /^invoice/ }).textContent).toContain('billing:access');
  expect(list().getByRole('button', { name: /^old/ }).textContent).toContain('Password not saved');
  expect(list().getByRole('button', { name: /^quarantine/ }).textContent).toContain('Used by the platform');
});

test('one: how to see its password; roles are given and taken', async () => {
  await show();
  open(/^invoice/);
  expect(side().getByText('quarantine machine show invoice-export')).toBeTruthy();
  expect(side().queryByText(/panel/i)).toBeNull(); // no program manages the panel
  fireEvent.click(side().getByLabelText('Staff'));
  await pass(1_100);
  expect(change).toHaveBeenCalledWith('one', 'machine.grant', { user_id: '901', name: 'invoice-export', app: 'portal', role: 'portal:staff' }, undefined);
  expect(list().getByRole('button', { name: /^invoice/ }).textContent).toContain('portal:staff');
});

test('a password that is not saved: what to do', async () => {
  await show();
  open(/^old/);
  expect(said()).toContain('remove this program and add it again');
  expect(said()).not.toContain('machine show');
});

test('removing needs its name', async () => {
  await show();
  open(/^old/);
  fireEvent.click(side().getByRole('button', { name: 'Remove from dev…' }));
  const sure = side().getByRole<HTMLButtonElement>('button', { name: 'Remove from dev' });
  expect(sure.disabled).toBe(true);
  fireEvent.change(side().getByLabelText(/^Type/), { target: { value: 'old-import' } });
  fireEvent.click(sure);
  await pass(1_500);
  expect(change).toHaveBeenCalledWith('one', 'machine.remove', { user_id: '902', name: 'old-import' }, 'old-import');
  expect(text()).toContain('old-import is removed from dev.');
  expect(list().queryByRole('button', { name: /^old/ })).toBeNull();
});

test('one the platform uses can only be looked at', async () => {
  await show();
  open(/^quarantine/);
  expect(said()).toContain("can't be changed here");
  expect(side().queryByRole('button', { name: /Remove/ })).toBeNull();
  for (const box of side().getAllByRole('checkbox')) expect(box.getAttribute('aria-disabled')).toBe('true');
});

test('at "people": nothing to change, and how to allow it', async () => {
  servers = [server({ access: 'people' })];
  await show();
  expect(screen.queryByRole('button', { name: 'Add a program' })).toBeNull();
  expect(side().getByText('quarantine panel access manage')).toBeTruthy();
  open(/^invoice/);
  expect(side().queryByRole('button', { name: /Remove/ })).toBeNull();
});

test('an older platform, and a server that does not answer', async () => {
  servers = [server({ operations: ['status'] })];
  await show();
  expect(text()).toContain('needs platform 1.37.0 or newer');
  cleanup();
  servers = [server()];
  refused = 'no_answer';
  await show();
  expect(text()).toContain("The server didn't answer.");
  refused = null;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await pass(50);
  expect(list().getAllByRole('listitem')).toHaveLength(3);
});

test('adding: checked while typing, sent, followed, and then it is there', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add a program' }));
  expect(add().disabled).toBe(true);
  fill('Report Bot');
  expect(said()).toContain('Small letters, digits and hyphens');
  fill('old-import');
  expect(said()).toContain('There is one with this name already.');
  expect(add().disabled).toBe(true);
  fill('report-bot', undefined, 'zitadel');
  expect(said()).toContain('a command on dev prints it');
  fill('report-bot');
  expect(said()).toContain('Billing gets the password, and restarts.');
  actions.changeComponent.mockImplementation(async () => { job = { connected: true, change: adding() }; return { id: 'x' }; });
  fireEvent.click(add());
  await pass(50);
  expect(actions.changeComponent).toHaveBeenCalledWith('one', { action: 'machine-add', app: 'billing', version: '', expect: '', data: { name: 'report-bot', app: 'billing', role: 'billing:access' } }, '');
  expect(side().getByRole('heading', { name: 'Adding the program report-bot' })).toBeTruthy();
  world.machines.push({ user_id: '950', name: 'report-bot', locked: false, saved: true, roles: [{ app: 'billing', role: 'billing:access' }] });
  job = { connected: true, change: adding({ result: 'done', finishedAt: NOW.toISOString() }) };
  await pass(3_100);
  expect(side().getByRole('heading', { level: 2 }).textContent).toBe('report-bot');
  expect(said()).toContain('Billing gets its name and password as MACHINE_CLIENT_ID_REPORT_BOT and MACHINE_CLIENT_SECRET_REPORT_BOT');
});

test('one that was added before the page opened is not news', async () => {
  job.change = adding({ result: 'done', finishedAt: NOW.toISOString() });
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add a program' }));
  await pass(15_100);
  expect(side().getByLabelText('Name')).toBeTruthy();
  expect(text()).not.toContain('Added.');
});

test('adding that ends before the page looks again', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add a program' }));
  fill('report-bot');
  world.machines.push({ user_id: '950', name: 'report-bot', locked: false, saved: true, roles: [] });
  actions.changeComponent.mockImplementation(async () => { job = { connected: true, change: adding({ result: 'done', finishedAt: NOW.toISOString() }) }; return { id: 'x' }; });
  fireEvent.click(add());
  await pass(50);
  expect(said()).toContain('MACHINE_CLIENT_SECRET_REPORT_BOT');
});

test('adding failed at saving: says that the account is there, and can try again', async () => {
  job.change = adding();
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'See how it goes' }));
  actions.changeComponent.mockResolvedValue({ id: 'x' });
  job = { connected: true, change: null };
  await pass(3_100);
  fill('report-bot');
  job = { connected: true, change: adding({ result: 'failed', failedStep: 'write', again: true, finishedAt: NOW.toISOString(), steps: [{ name: 'write', state: 'failed', startedAt: null }] }) };
  fireEvent.click(add());
  await pass(50);
  expect(said()).toContain('its password is not saved');
  expect(said()).not.toContain('Nothing was changed');
  fireEvent.click(side().getByRole('button', { name: 'Try again' }));
  await pass(50);
  expect(actions.repeat).toHaveBeenCalledWith('one');
});

test('adding is refused, or not possible yet: says why', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add a program' }));
  actions.changeComponent.mockResolvedValue({ refused: 'busy' });
  fill('report-bot');
  fireEvent.click(add());
  await pass(50);
  expect(side().getByRole('alert').textContent).toContain('Another change is running');
  cleanup();
  job = { connected: false, change: null };
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add a program' }));
  expect(side().getByRole('link', { name: 'connect GitHub' })).toBeTruthy();
});

test('on prod: shows what comes along, and wants its name', async () => {
  servers = [server({}, { environment: 'prod' })];
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add a program' }));
  await pass(50);
  expect(said()).toContain('Run billing 3.4.0 on prod');
  fill('report-bot');
  expect(add('prod').disabled).toBe(true);
  fireEvent.change(side().getByLabelText(/^Type/), { target: { value: 'prod' } });
  fireEvent.click(add('prod'));
  await pass(50);
  expect(actions.changeComponent).toHaveBeenCalledWith('one', expect.objectContaining({ expect: '2'.repeat(40) }), 'prod');
});
