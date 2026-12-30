import { describe, expect, test } from 'vitest';
import { componentState, explain, summarize } from '../lib/state.ts';
import { ago, component, container, NOW, report } from './helpers/report.ts';

const state = (...args: Parameters<typeof component>) => componentState(component(...args), NOW);

describe('a component that is on', () => {
  test.each([
    ['all running, healthy or without a check', [container({ health: 'healthy' }), container({ service: 'b' })], 'running'],
    ['one still starting', [container({ health: 'starting' }), container({ service: 'b' })], 'starting'],
    ['unhealthy, while another starts', [container({ health: 'unhealthy' }), container({ service: 'b', health: 'starting' })], 'attention'],
    ['restarting', [container({ state: 'restarting' }), container({ service: 'b', health: 'starting' })], 'attention'],
    ['paused', [container({ state: 'paused' })], 'attention'],
    ['dead', [container({ state: 'dead' })], 'attention'],
    ['made but never started', [container(), container({ service: 'b', state: 'created' })], 'attention'],
    ['a finished job beside a running one', [container(), container({ service: 'job', state: 'exited', restart: 'no' })], 'running'],
    ['the same with on-failure', [container(), container({ service: 'job', state: 'exited', restart: 'on-failure' })], 'running'],
    ['a job that failed', [container(), container({ service: 'job', state: 'exited', restart: 'no', exit_code: 1 })], 'attention'],
    ['stopped, but should always run', [container(), container({ service: 'b', state: 'exited' })], 'attention'],
    ['only finished jobs', [container({ state: 'exited', restart: 'no' })], 'attention'],
    ['no containers', [], 'not-started'],
  ])('%s', (_name, containers, expected) => { expect(state(containers)).toBe(expected); });

  test('a service without a container needs attention, by name', () => {
    expect(explain(component([container()], { services: ['web', 'worker'] }), NOW)).toEqual({ state: 'attention', why: ['worker is missing'] });
  });
  test('says what is wrong', () => {
    const { why } = explain(component([container({ health: 'unhealthy' }), container({ service: 'b', state: 'exited', exit_code: 137 }), container({ service: 'c', state: 'restarting' })]), NOW);
    expect(why).toEqual(['web is unhealthy', 'b has stopped (exit code 137)', 'c keeps restarting']);
  });
});

test('a component that is off', () => {
  expect(state([], { wanted: false })).toBe('off');
  expect(state([container({ state: 'exited' })], { wanted: false })).toBe('off');
  expect(state([container()], { wanted: false })).toBe('unexpected');
  expect(state([container({ state: 'restarting' })], { wanted: false })).toBe('unexpected');
});

test('the runner may be away for two minutes between jobs, by our clock', () => {
  const runner = (over: object, lastUp: string) =>
    componentState(component([container({ service: 'runner', ...over })], { name: 'runner' }), NOW, { runner: lastUp });
  expect(runner({ state: 'exited' }, ago(60))).toBe('running');
  expect(runner({ state: 'restarting' }, ago(60))).toBe('running');
  expect(runner({ state: 'exited' }, ago(121))).toBe('attention');
  // A crash at every start renews finished_at. It does not help.
  expect(runner({ state: 'restarting', exit_code: 1, finished_at: ago(5) }, ago(121))).toBe('attention');
  expect(state([], { name: 'runner' })).toBe('not-started');
});

test('the VPN is a container and a network interface', () => {
  const vpn = (interface_up: boolean, wanted = true) => state(wanted ? [container()] : [], { name: 'vpn', interface_up, wanted });
  expect(vpn(true)).toBe('running');
  expect(vpn(false)).toBe('attention');
  expect(vpn(true, false)).toBe('unexpected');
  expect(vpn(false, false)).toBe('off');
});

test('the summary of a server', () => {
  expect(summarize(report(), NOW)).toEqual({ running: 1, attention: 1 });
});

test('a VPN that is up without its gateway needs attention', () => {
  const vpn = component([], { name: 'vpn', services: ['vpn-gateway'], interface_up: true });
  expect(explain(vpn, NOW)).toMatchObject({ state: 'attention', why: expect.arrayContaining(['vpn-gateway is missing']) });
});
