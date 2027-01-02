// What the page gets: /api/state's answer. Dates are text, states are worked
// out, and nothing is in it that the page does not show.
import type { Entry } from './history.ts';
import type { ServerView } from './servers.ts';
import type { Component, Report } from './report.ts';
import { explain, problem, summarize, type NodeState } from './state.ts';

export type NodeView = Pick<Component, 'name' | 'title' | 'summary' | 'category' | 'always_on' | 'version' | 'url' | 'needs' | 'stopped' | 'lock' | 'default_version' | 'start_note' | 'memory' | 'settings'> & {
  state: NodeState;
  why: string[];
  since: string | null;
  containers: { service: string; bad: boolean; running: boolean }[];
};

export type ServerState = {
  id: string;
  environment: string;
  domain: string;
  reachable: boolean;
  lastSeenAt: string | null;
  problem: ServerView['problem'];
  reportedAt: string | null; // when the state shown was true
  coreVersion: string;
  access: Report['access']; // what the panel may do there
  operations: string[]; // what it can do
  changes: string[]; // the panel's changes it has
  host: { memory_total: number; memory_available: number; disk_total: number; disk_available: number } | null;
  summary: { running: number; attention: number };
  components: NodeView[];
};

// `now` is the panel's clock: the page counts "4 minutes ago" from it, not
// from the visitor's.
export type StateView = { now: string; servers: ServerState[] };

export function stateView(servers: ServerView[], now: Date): StateView {
  return { now: now.toISOString(), servers: servers.map(serverState) };
}

function serverState({ report, reportedAt, since, runnerLastUp, ...server }: ServerView): ServerState {
  const at = reportedAt ?? new Date(0);
  return {
    id: server.id,
    environment: server.environment,
    domain: server.domain,
    reachable: server.reachable,
    lastSeenAt: server.lastSeenAt?.toISOString() ?? null,
    problem: server.problem,
    reportedAt: report && reportedAt ? reportedAt.toISOString() : null,
    coreVersion: report?.core_version ?? '',
    access: report?.access ?? 'view',
    operations: report?.operations ?? [],
    changes: report?.changes ?? [],
    host: report?.host ?? null,
    summary: report ? summarize(report, at, runnerLastUp) : { running: 0, attention: 0 },
    components: uniqueByName(report?.components ?? []).map((c) => ({
      name: c.name, title: c.title, summary: c.summary, category: c.category,
      always_on: c.always_on, version: c.version, url: c.url, needs: c.needs,
      stopped: c.stopped, lock: c.lock, default_version: c.default_version, start_note: c.start_note, memory: c.memory, settings: c.settings,
      ...explain(c, at, runnerLastUp),
      since: since[c.name]?.toISOString() ?? null,
      containers: c.containers.map((one) => ({ service: one.service, bad: problem(one) !== null, running: one.state === 'running' })),
    })),
  };
}

const uniqueByName = (list: Component[]) => [...new Map(list.map((c) => [c.name, c])).values()];

export type HistoryEntry = Pick<Entry, 'id' | 'actor' | 'action' | 'server' | 'target' | 'result'> & {
  at: string; detail: { app?: string; role?: string; open?: boolean; version?: string; roles?: { app: string; role: string }[];
  settings?: { title: string; from: string; to: string }[]; secret?: string; program?: string; elsewhere?: boolean; host?: string };
};
export const historyView = (entries: Entry[]): HistoryEntry[] => entries.map(({ at, detail: { app, role, open, roles, version, settings, secret, program, elsewhere, host }, ...entry }) => (
  { ...entry, at: at.toISOString(), detail: { app, role, open, roles, version, settings, secret, program, elsewhere, host } as HistoryEntry['detail'] }));
