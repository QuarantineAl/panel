// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Restart } from '../components/Restart.tsx';
import type { NodeView, ServerState } from '../lib/view.ts';

const actions = vi.hoisted(() => ({ change: vi.fn() }));
vi.mock('../app/people/actions.ts', () => actions);
const c = (over: object = {}) => ({ name: 'shop', title: 'Shop', state: 'running', lock: 'own', always_on: false, needs: [], ...over }) as unknown as NodeView;
const show = (one = c(), on: object = {}, { current = true, changing = false } = {}) => render(
  <Restart c={one} current={current} changing={changing} server={{ id: 'one', environment: 'dev', access: 'manage', operations: ['app.restart'], components: [one, c({ name: 'wiki', title: 'Wiki', needs: ['garage'] })], ...on } as unknown as ServerState} />);
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string) => act(async () => { fireEvent.click(button(name)); await vi.advanceTimersByTimeAsync(1_500); });
const text = () => document.body.textContent!;
const answer = (state: object) => vi.stubGlobal('fetch', vi.fn(async () => Response.json(state)));

beforeEach(() => { vi.useFakeTimers(); actions.change.mockReset().mockResolvedValue({ id: 'x' }); answer({ state: 'done', result: {} }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

test('restarts straight away on dev', async () => {
  show();
  await press('Restart');
  expect(actions.change).toHaveBeenCalledWith('one', 'app.restart', { app: 'shop' }, undefined);
  expect(screen.getByRole('status').textContent).toContain('Restarted');
});
test('asks first on prod, and wants its name', async () => {
  show(c(), { environment: 'prod' });
  await press('Restart…');
  expect(actions.change).not.toHaveBeenCalled();
  expect(button('Restart on prod').disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'shop' } });
  await press('Restart on prod');
  expect(actions.change).toHaveBeenCalledWith('one', 'app.restart', { app: 'shop' }, 'shop');
});
test('asks first when others use it', async () => {
  show(c({ name: 'garage', title: 'Garage', lock: 'bucket' }));
  await press('Restart…');
  expect(text()).toContain('Wiki uses it');
  await press('Restart on dev');
  expect(actions.change).toHaveBeenCalledWith('one', 'app.restart', { app: 'garage' }, '');
});
test('says why it did not work', async () => {
  answer({ state: 'refused', code: 'no_containers' });
  show();
  await press('Restart');
  expect(screen.getByRole('alert').textContent).toContain('no containers');
});
test.each([
  ['an older platform', c(), { operations: [] }], ['a level below manage', c(), { access: 'people' }], ['off', c({ state: 'off' }), {}], ['turned off, still running', c({ state: 'unexpected' }), {}], ['not started', c({ state: 'not-started' }), {}],
  ['part of the platform', c({ lock: 'platform' }), {}], ['always on', c({ lock: 'always', always_on: true }), {}], ['SigNoz', c({ name: 'signoz', lock: '' }), {}], ['the VPN', c({ name: 'vpn', lock: '' }), {}],
])('%s: no button', (_, one, on) => {
  show(one, on);
  expect(screen.queryByRole('button')).toBeNull();
});
test('not while another change runs, or what is shown is old', () => {
  show(c(), {}, { changing: true });
  expect(button('Restart').disabled).toBe(true);
  cleanup();
  show(c(), {}, { current: false });
  expect(button('Restart').disabled).toBe(true);
});
