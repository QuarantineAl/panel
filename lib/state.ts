// Compares what the server's configuration wants with what Docker has.
import type { Component, Container, Report } from './report.ts';

export type NodeState = 'running' | 'starting' | 'attention' | 'not-started' | 'unexpected' | 'off';

export const LABELS: Record<NodeState, string> = {
  running: 'Running',
  starting: 'Starting',
  attention: 'Needs attention',
  'not-started': 'Not started',
  unexpected: 'Running but not in the configuration',
  off: 'Off',
};

// The CI runner stops after every job and starts again.
const RUNNER_PAUSE_MS = 120_000;

// When each of the runner's containers was last up, by the panel's clock.
export type LastUp = Record<string, string>;

export function runnerLastUp(report: Report, before: LastUp, now: Date): LastUp {
  const containers = report.components.find(({ name }) => name === 'runner')?.containers ?? [];
  // One we see for the first time gets the whole pause.
  return Object.fromEntries(containers.map(({ service, state }) => [service, state === 'running' ? now.toISOString() : before[service] ?? now.toISOString()]));
}

// `now` is when the report arrived. `why` names what is wrong, for people.
export function explain(c: Component, now: Date, lastUp: LastUp = {}): { state: NodeState; why: string[] } {
  if (!c.wanted) {
    const there = c.interface_up === true || c.containers.some(({ state }) => state !== 'exited' && state !== 'created' && state !== 'dead');
    return { state: there ? 'unexpected' : 'off', why: [] };
  }
  if (c.containers.length === 0 && c.interface_up !== true) return { state: 'not-started', why: [] };

  const active = c.containers.filter((container) => !isDone(container));
  const problems = active.map((container) => (c.name === 'runner' && isBetweenJobs(container, now, lastUp) ? null : problem(container)));
  const have = new Set(c.containers.map(({ service }) => service));
  const why = [
    ...problems.filter((text) => text !== null),
    ...c.services.filter((service) => !have.has(service)).map((service) => `${service} is missing`),
    ...(active.length === 0 ? ['nothing is running'] : []),
    ...(c.interface_up === false ? ['its network interface is down'] : []),
  ];
  if (why.length > 0) return { state: 'attention', why };
  return { state: active.some(({ health }) => health === 'starting') ? 'starting' : 'running', why };
}

export const componentState = (c: Component, now: Date, lastUp?: LastUp): NodeState => explain(c, now, lastUp).state;

export function summarize(report: Report, now: Date, lastUp?: LastUp): { running: number; attention: number } {
  const states = report.components.map((c) => componentState(c, now, lastUp));
  return {
    running: states.filter((s) => s === 'running').length,
    attention: states.filter((s) => s === 'attention' || s === 'not-started').length,
  };
}

// A one-time job that ended well, like SigNoz's migrator.
const isDone = (c: Container) => c.state === 'exited' && c.exit_code === 0 && ['no', '', 'on-failure'].includes(c.restart);

// Not measured from finished_at: a runner that crashes on every start keeps
// renewing that, and it is the server's clock.
const isBetweenJobs = (c: Container, now: Date, lastUp: LastUp) =>
  (c.state === 'exited' || c.state === 'restarting') && Object.hasOwn(lastUp, c.service)
  && now.getTime() - Date.parse(lastUp[c.service]) <= RUNNER_PAUSE_MS;

export function problem(c: Container): string | null {
  switch (c.state) {
    case 'running': return c.health === 'unhealthy' ? `${c.service} is unhealthy` : null;
    case 'exited': return isDone(c) ? null : `${c.service} has stopped (exit code ${c.exit_code})`;
    case 'restarting': return `${c.service} keeps restarting`;
    case 'created': return `${c.service} was never started`;
    default: return `${c.service} is ${c.state}`;
  }
}
