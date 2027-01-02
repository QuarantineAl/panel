// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ComponentChange, reason } from '../components/ComponentChange.tsx';
import type { ChangeView, Step } from '../lib/components.ts';
import type { NodeView, ServerState } from '../lib/view.ts';

const actions = vi.hoisted(() => ({ changeComponent: vi.fn(), stop: vi.fn(), repeat: vi.fn() }));
vi.mock('../app/components/actions.ts', () => actions);
const NOW = Date.parse('2026-12-31T10:00:00Z');
const c = (over: object = {}) => ({
  name: 'n8n', title: 'n8n', category: 'tools', state: 'running', why: [], needs: [], containers: [], version: '', default_version: '1.2', lock: '', start_note: '', always_on: false, url: '', summary: '', since: null, ...over,
}) as unknown as NodeView;
const OFF = { state: 'off' };
const server = (one: NodeView, over: object = {}) => ({
  id: 'one', environment: 'dev', access: 'manage', operations: ['deploy.pending'], changes: [], host: { memory_total: 8e9, memory_available: 1.4e9, disk_total: 1, disk_available: 1 }, components: [one, c({ name: 'shop', title: 'Shop', needs: ['garage'] })], ...over,
}) as unknown as ServerState;
const steps = (...states: Step['state'][]): Step[] => states.map((state, i) => ({ name: (['allow', 'write', 'deploy', 'save'] as const)[i], state, startedAt: null }));
const change = (over: Partial<ChangeView> = {}): ChangeView => ({
  id: 'x', app: 'n8n', action: 'on', version: '', askedAt: '2026-12-31T09:58:00Z', finishedAt: '2026-12-31T09:59:00Z', result: 'failed', failedStep: 'deploy',
  steps: steps('done', 'done', 'failed'), url: 'https://github.example/runs/1', log: [], silent: false, undo: { action: 'off', version: '' }, again: over.undo !== null && (over.result ?? 'failed') !== 'done', program: null, standing: null, ...over,
});
const refresh = vi.fn(async () => {});
const show = (one = c(OFF), { on = {}, connected = true, newest = null as ChangeView | null, current = true } = {}) =>
  render(<ComponentChange server={server(one, on)} current={current} now={NOW} c={one} job={{ connected, change: newest }} refresh={refresh} onSelect={() => {}} />);
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string) => act(async () => { fireEvent.click(button(name)); });
const text = () => document.body.textContent!;

beforeEach(() => { for (const one of Object.values(actions)) one.mockReset().mockResolvedValue({}); vi.stubGlobal('fetch', vi.fn(async () => Response.json({ refused: 'no_answer' }))); });
afterEach(cleanup);

test.each([
  ['an older platform', { operations: ['status'] }, true, 'quarantine app add n8n'],
  ['GitHub not connected', {}, false, 'connect GitHub'],
  ['a level below manage', { access: 'people' }, true, 'quarantine panel access manage'],
])('%s: the command, and no button', (_, on, connected, says) => {
  show(c(OFF), { on, connected });
  expect(text()).toContain(says);
  expect(text()).toContain('quarantine app add n8n');
  expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
});

test('what must be known before turning on is there before the button', () => {
  show(c({ ...OFF, start_note: 'The first visitor chooses the password.' }));
  expect(text()).toMatch(/first visitor chooses the password.*Turn on/);
});

test('your own app: off, and on again with the version it has', async () => {
  const mine = { name: 'shop2', title: 'Shop 2', lock: 'own', default_version: '', version: 'dev' };
  show(c({ ...mine, stopped: false }));
  expect(screen.queryByRole('button', { name: 'Change version…' })).toBeNull();
  await press('Turn off…');
  expect(text()).toContain('Its deploys go on, but they don\'t start it');
  await press('Turn off on dev');
  expect(actions.changeComponent).toHaveBeenLastCalledWith('one', { action: 'off', app: 'shop2', version: '', expect: '' }, '');
  cleanup();
  show(c({ ...mine, ...OFF, stopped: true }));
  expect(text()).toContain('runs its newest version');
  await press('Turn on');
  expect(actions.changeComponent).toHaveBeenLastCalledWith('one', { action: 'on', app: 'shop2', version: 'dev', expect: '' }, undefined);
});
test.each([
  ['an older platform', {}, 'platform 1.42.0'], ['never deployed here', { ...OFF, stopped: false }, 'Its next deploy turns it on'],
])('your own app, %s: no button, and why', (_, over, says) => {
  show(c({ lock: 'own', ...over }));
  expect(text()).toContain(says);
  expect(screen.queryByRole('button')).toBeNull();
});
test('turned on: who may open it is only new for a tool, an own app kept its roles', () => {
  const done = change({ result: 'done', failedStep: null, undo: null });
  show(c(), { newest: done });
  expect(text()).toContain('nobody may open it');
  cleanup();
  show(c({ lock: 'own', stopped: false }), { newest: done });
  expect(text()).toContain('Turned on');
  expect(text()).not.toContain('nobody may open it');
});
test('your own app without GitHub: the commands that keep its entry', () => {
  show(c({ lock: 'own', stopped: false }), { connected: false });
  expect(text()).toContain('quarantine app stop n8n');
  cleanup();
  show(c({ lock: 'own', ...OFF, stopped: true }), { connected: false });
  expect(text()).toContain('quarantine app start n8n');
  expect(text()).not.toContain('app add');
  cleanup();
  show(c({ ...OFF, stopped: true }), { connected: false }); // a tool, stopped by hand
  expect(text()).toContain('quarantine app start n8n');
});

test('refused: says why', async () => {
  actions.changeComponent.mockResolvedValue({ refused: 'busy' });
  show();
  await press('Turn on');
  expect(actions.changeComponent).toHaveBeenCalledWith('one', { action: 'on', app: 'n8n', version: '', expect: '' }, undefined);
  expect(screen.getByRole('alert').textContent).toContain('Another change is running');
});

test('the answer got lost: does not say that it failed', async () => {
  actions.changeComponent.mockRejectedValue(new Error('network'));
  show();
  await press('Turn on');
  expect(screen.getByRole('alert').textContent).toContain("can't tell how this ended");
});

test('turning off something others use needs its name', async () => {
  show(c({ name: 'garage', title: 'Garage' }));
  await press('Turn off…');
  expect(text()).toContain('Shop uses it and will stop working right');
  expect(button('Turn off on dev').disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'garage' } });
  await press('Turn off on dev');
  expect(actions.changeComponent).toHaveBeenCalledWith('one', expect.objectContaining({ action: 'off', app: 'garage' }), 'garage');
});

test('the same version is no change; an empty one is the default', async () => {
  show(c({ version: '1.1' }));
  await press('Change version…');
  expect(button('Change the version').disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Version'), { target: { value: '' } });
  await press('Change the version');
  expect(actions.changeComponent).toHaveBeenCalledWith('one', expect.objectContaining({ action: 'version', version: '' }), '');
});

test('a component whose version the platform decides has no version button', () => {
  show(c({ default_version: '' }));
  expect(screen.queryByRole('button', { name: 'Change version…' })).toBeNull();
});

test('another change runs: no buttons', () => {
  show(c(OFF), { newest: change({ app: 'shop', result: null }) });
  expect(text()).toContain('Another change is running on dev');
  expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
});

test('a server that is gone takes nothing', () => {
  show(c(OFF), { current: false });
  expect(button('Turn on').disabled).toBe(true);
});

test('a failed deploy: the reason, undo and try again', async () => {
  show(c(OFF), { newest: change({ log: ['pulling', '[quarantine] ERROR: n8n is not healthy', '##[error]Process completed with exit code 1.'] }) });
  expect(screen.getByRole('alert').textContent).toBe('n8n is not healthy');
  await press('Try again');
  expect(actions.repeat).toHaveBeenCalledWith('one');
  await press('Undo');
  expect(actions.changeComponent).toHaveBeenCalledWith('one', { action: 'off', app: 'n8n', version: '', expect: '' }, undefined);
});

test('undo on prod: the old version is what the server runs, and git must get it back', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ base: 'b', head: 'a'.repeat(40), more: false, commits: [] })));
  show(c({ version: '1.1' }), { on: { environment: 'prod' }, newest: change({ action: 'version', version: '9', undo: { action: 'version', version: '1.1' } }) });
  await press('Undo');
  fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'prod' } });
  await act(async () => {});
  expect(button('Change the version').disabled).toBe(false);
});

test('another app has a failed change: that one first', () => {
  show(c(), { newest: change({ app: 'shop', finishedAt: '2026-12-20T09:59:00Z', undo: { action: 'version', version: '1' }, action: 'version', version: '9' }) });
  expect(text()).toContain('is in git, but not on dev');
  expect(button('Shop')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Turn off…' })).toBeNull();
});

test('turned on with the default version, by a later deploy: nothing to undo', () => {
  show(c({ version: '1.2' }), { newest: change({ result: 'replaced' }) });
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  expect(button('Turn off…')).toBeTruthy();
});

test('refused before it was saved: nothing changed, and it can be asked again', () => {
  show(c(OFF), { newest: change({ failedStep: 'write', undo: null, steps: steps('done', 'failed') }) });
  expect(text()).toContain('Nothing was changed');
  expect(button('Turn on')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('a later deploy did it after all: no old failure', () => {
  show(c(), { newest: change() });
  expect(text()).not.toContain('Not turned on');
  expect(button('Turn off…')).toBeTruthy();
});

test('secrets not saved: it is on, and says what is left', () => {
  show(c(), { newest: change({ failedStep: 'save', steps: steps('done', 'done', 'done', 'failed') }) });
  expect(text()).toContain('Turned on');
  expect(text()).toContain('its new passwords are not in git yet');
  expect(button('Try again')).toBeTruthy();
});

test('GitHub does not answer while it runs', () => {
  show(c(OFF), { newest: change({ result: null, silent: true, steps: steps('done', 'done', 'running') }) });
  expect(text()).toContain('The change goes on without this page');
});

const SIGNOZ = { name: 'signoz', title: 'SigNoz', category: 'shared', default_version: '' };
test('SigNoz on: warns when there is little memory', () => {
  show(c({ ...SIGNOZ, ...OFF }));
  expect(text()).toMatch(/needs about 1.2 GB of memory.*only 1.4 GB free.*Turn on/);
  cleanup();
  show(c({ ...SIGNOZ, ...OFF }), { on: { host: { memory_total: 16e9, memory_available: 6e9 } } });
  expect(text()).not.toContain('only');
});

test('SigNoz off: says what is lost, and has no version', async () => {
  show(c(SIGNOZ));
  expect(screen.queryByRole('button', { name: 'Change version…' })).toBeNull();
  await press('Turn off…');
  expect(text()).toContain('its alerts are silent');
  await press('Turn off on dev');
  expect(actions.changeComponent).toHaveBeenCalledWith('one', { action: 'off', app: 'signoz', version: '', expect: '' }, '');
});

test('the VPN off: only with its name', async () => {
  show(c({ name: 'vpn', title: 'VPN', default_version: '' }));
  await press('Turn off…');
  expect(text()).toContain('Nobody gets in through it');
  expect(button('Turn off on dev').disabled).toBe(true);
});

test('a VPN that was never installed: the command', () => {
  show(c({ name: 'vpn', title: 'VPN', ...OFF, lock: 'install' }));
  expect(text()).toContain('quarantine vpn install');
  expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
});

test('a server too old for the switches: the line in the manifest', () => {
  show(c({ ...SIGNOZ, lock: 'platform' }));
  expect(text()).toContain('observability');
  expect(screen.queryByRole('button', { name: 'Turn off…' })).toBeNull();
});

test('SigNoz still runs after it was turned off', () => {
  const failed = change({ app: 'signoz', action: 'off', failedStep: 'stop', undo: { action: 'on', version: '' }, steps: steps('done', 'done', 'done') });
  show(c({ ...SIGNOZ, state: 'unexpected' }), { newest: failed });
  expect(text()).toContain('It is off in git, and still runs on dev');
  expect(button('Try again')).toBeTruthy();
  cleanup();
  show(c({ ...SIGNOZ, ...OFF }), { newest: failed });
  expect(text()).not.toContain('still runs');
  cleanup();
  show(c({ ...SIGNOZ, state: 'unexpected' }));
  expect(button('Stop it')).toBeTruthy();
});

test('a failed change that the server has by now: no old failure', () => {
  show(c({ version: '9' }), { on: { changes: ['x'] }, newest: change({ action: 'version', version: '8', undo: { action: 'version', version: '1' } }) });
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('texts from outside are only text', () => {
  show(c({ ...OFF, start_note: '<img src=x>' }), { newest: change({ log: ['ERROR: <img src=x>'] }) });
  expect(document.querySelector('img')).toBeNull();
});

test('the reason in a log', () => {
  expect(reason(['ERROR: first', 'ERROR: last', '##[error]Process completed with exit code 1.'])).toBe('last');
  expect(reason(['##[error]The runner was lost'])).toBe('The runner was lost');
  expect(reason(['hello'])).toBeNull();
});

test('an undo that was refused: says why, and the change before it can still be undone', async () => {
  const standing = { id: 'w', action: 'on' as const, version: '', result: 'failed', failedStep: 'deploy' as const, undo: { action: 'off' as const, version: '' } };
  const newest = change({ action: 'off', failedStep: 'allow', undo: null, steps: steps('failed'), log: ['ERROR: not now'], standing });
  show(c(OFF), { newest });
  expect(text()).toContain('not now');
  expect(text()).toContain('The change before it is still in git, but not on dev.');
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  await press('Undo');
  expect(actions.changeComponent).toHaveBeenCalledWith('one', expect.objectContaining({ action: 'off', app: 'n8n' }), undefined);
  cleanup();
  show(c(OFF), { newest, on: { changes: ['w'] } }); // a later deploy brought it
  expect(text()).not.toContain('still in git');
});

test('a program that failed at the first step: its account may be there', () => {
  const newest = change({ action: 'machine-add', failedStep: 'allow', undo: null, program: 'report-bot', steps: steps('failed') });
  show(c(), { newest });
  expect(text()).not.toContain('Nothing was changed');
  expect(text()).toContain('Look under Programs');
});
