// Turning components on and off, and changing their version. The panel asks
// GitHub to run the organization's change.yml and follows it; the server that
// changes decides whether it allows it.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db } from './db.ts';
import { cancelRun, connection, findRun, GitHubError, readLog, readRun, repeatRun, startWorkflow, type Job } from './github.ts';
import { addEntry } from './history.ts';
import { confirmAdmin, verifyAdmin, type Admin, type Refusal } from './identity.ts';
import { mailSchema } from './mail.ts';
import { ask } from './operations.ts';
import { MACHINE_NAME, type Pending, type Result } from './messages.ts';
import type { Asking } from './people.ts';
import type { Component } from './report.ts';
import { listServers, type ServerView } from './servers.ts';
import { mustTypeForComponent, onlyInGit, SWITCHES, switches, usedBy, type Action, type Data } from './confirm.ts';
import { misfit, shown, valuesSchema, type Secret, type Setting, type Values } from './componentSettings.ts';

const START_MS = 120_000; // until GitHub must know our run
const RUNNER_MS = 15 * 60_000; // how long the server's check may wait
const LOST_MS = 3 * 3600_000;
const AGAIN_MS = 3_000; // GitHub is asked at most this often

const key = z.string().regex(/^[A-Z][A-Z0-9_]{0,99}$/);
const sealed = z.string().max(60_000).regex(/^[A-Za-z0-9+/]+=*$/);
const common = {
  app: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
  version: z.string().regex(/^([A-Za-z0-9_][A-Za-z0-9._-]{0,127})?$/),
  expect: z.string().regex(/^([0-9a-f]{40})?$/),
};
const request = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.enum(['on', 'off', 'version']), data: z.undefined().optional() }),
  z.object({ ...common, action: z.literal('set'), version: z.literal(''), data: z.object({ values: valuesSchema }) }),
  z.object({ ...common, action: z.literal('secret'), version: z.literal(''), data: z.object({ key, sealed }) }),
  z.object({ ...common, action: z.literal('email'), app: z.literal('zitadel'), version: z.literal(''), data: z.object({ values: mailSchema, sealed }) }),
  z.object({ ...common, action: z.literal('secret-undo'), version: z.literal(''), data: z.object({ key, change: z.uuid() }) }),
  z.object({ ...common, action: z.literal('machine-add'), version: z.literal(''), data: z.object({ name: z.string().regex(MACHINE_NAME), app: common.app, role: z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/) }) }),
]);
export type ComponentRequest = { action: Action; app: string; version: string; expect: string; data?: Data };
export type AskedComponent = { id: string } | { refused: Refusal | string };

const byId = async (db: Db, id: string): Promise<ServerView | undefined> => (await listServers(db, new Date())).find((one) => one.id === id);

// Who asks, and whether this server takes changes at all.
async function allowed(db: Db, asking: Asking, serverId: unknown): Promise<{ admin: Admin; server: ServerView & { report: NonNullable<ServerView['report']> } } | { refused: string }> {
  const first = await verifyAdmin(asking.authorization);
  if (typeof first === 'string') return { refused: first };
  const id = z.uuid().safeParse(serverId);
  const server = id.success ? await byId(db, id.data) : undefined;
  if (!server?.reachable || !server.report) return { refused: 'not_reachable' };
  const admin = await confirmAdmin(asking.authorization, asking.accessToken);
  if (typeof admin === 'string') return { refused: admin };
  if (!server.report.operations.includes('deploy.pending')) return { refused: 'too_old' };
  if (server.report.access !== 'manage') return { refused: 'not_allowed' };
  if ((await connection(db)).state !== 'ready') return { refused: 'not_connected' };
  return { admin, server: server as never };
}

export function lockOf({ name, lock, wanted, stopped }: Pick<Component, 'name' | 'lock' | 'wanted' | 'stopped'>, action: Action): string | null {
  if (action === 'version' && SWITCHES.includes(name)) return 'platform';
  // Its own deploys do the rest, also the first time it goes on.
  if (lock === 'own') return action !== 'version' && stopped !== undefined && (wanted || stopped) ? null : lock;
  return lock === '' || (lock === 'bucket' && action !== 'off') || (lock === 'install' && action === 'off') ? null : lock;
}

// Off in git, and nobody stopped it.
const leftRunning = (c: Component) => SWITCHES.includes(c.name) && !c.wanted && (c.interface_up === true || c.containers.some(({ state }) => state === 'running'));

export async function requestComponent(db: Db, asking: Asking, serverId: unknown, asked: unknown, typed: unknown): Promise<AskedComponent> {
  const parsed = request.safeParse(asked);
  if (!parsed.success) return { refused: 'bad_version' };
  const who = await allowed(db, asking, serverId);
  if ('refused' in who) return who;
  const { admin, server } = who;
  const { action, app, version, expect, data } = parsed.data;
  const component = server.report.components.find(({ name }) => name === app);
  if (!component || (switches(action) && lockOf(component, action))) return { refused: 'locked' };
  // A failed deploy puts the server back, but git still has the change. So
  // undoing it looks, from the server alone, like nothing to do.
  const last = inGit(await recent(db, server.id));
  const undo = last && wasSaved(last) ? inverse(last) : null;
  const undoing = last?.app === app && undo?.action === action && undo.version === version && same(undo.data, data);
  if (last && (last.app !== app || !switches(last.action) || !switches(action)) && !undoing) {
    // Its deploy would bring the failed one along, and fail like it.
    const other = server.report.components.find(({ name }) => name === last.app);
    if (other && onlyInGit({ ...last, failedStep: last.failed_step, undo }, { ...other, on: other.wanted }, server.report.changes)) return { refused: 'unfinished' };
  }
  let detail: object = { app: component.title, version };
  let before = {};
  if (action === 'set') {
    const now = await settingsChange(server, component, data.values, undoing);
    if ('refused' in now) return now;
    ({ before, detail } = now);
  } else if (action === 'email') {
    if (!server.report.operations.includes('smtp.test')) return { refused: 'steps_too_old' };
    detail = { host: data.values.ZITADEL_SMTP_HOST };
  } else if (action === 'machine-add') {
    if (!server.report.operations.includes('machine.list')) return { refused: 'programs_too_old' };
    if (data.role === 'panel:admin') return { refused: 'locked' };
    detail = { app: component.title, program: data.name, role: data.role, ...(app === 'zitadel' && { elsewhere: true }) };
  } else if (action === 'secret' || action === 'secret-undo') {
    const now = await readSettings(server, app);
    if ('refused' in now) return now;
    const secret = now.secrets.find((one) => one.key === data.key);
    if (!secret) return { refused: 'locked' };
    if (now.problem && action === 'secret') return { refused: now.problem };
    detail = { app: component.title, secret: secret.title };
  } else if (component.wanted === (action === 'on') && !(action === 'off' && leftRunning(component)) && !undoing) return { refused: 'changed' };
  const needed = mustTypeForComponent(action, app, server.environment, usedBy(app, server.report.components).length > 0);
  if (needed !== null && !(typeof typed === 'string' && typed.trim().toLowerCase() === needed)) return { refused: 'typed' };
  // On prod, someone has seen the list of what comes along.
  if (server.environment === 'prod' && !expect) return { refused: 'bad_request' };

  return begin(db, admin, server, component, { ...parsed.data, before, detail });
}

// What is kept of it here.
const unsealed = (data: Data | undefined) => {
  const { sealed: _, ...rest } = { sealed: '', ...data };
  return rest;
};

// Writes the change down, and asks GitHub to start it.
type Begin = { action: Action; app: string; version: string; expect: string; data?: Data; before: object; detail: object };
async function begin(db: Db, admin: Admin, server: ServerView, was: Pick<Component, 'wanted' | 'version'>, { action, app, version, expect, data, before, detail }: Begin): Promise<AskedComponent> {
  const id = randomUUID();
  const at = new Date();
  const started = await db.transaction(async (query) => {
    const [row] = await query(
      `INSERT INTO component_changes (id, server_id, app, action, version, was_on, was_version, asked_at, data, before) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (server_id) WHERE result IS NULL DO NOTHING RETURNING id`,
      [id, server.id, app, action, version, was.wanted, was.version, at, unsealed(data), before]);
    if (row) await addEntry(query, { at, actor: admin, action: `component.${action}`, serverId: server.id, operationId: id, detail });
    return Boolean(row);
  });
  if (!started) return { refused: 'busy' };
  try {
    const run = await startWorkflow(db, {
      environment: server.environment, action, app, version, expect, asked_at: String(Math.floor(at.getTime() / 1000)), change_id: id,
      ...(data && { data: JSON.stringify(data) }), // an older change.yml doesn't know it
    });
    await db.query('UPDATE component_changes SET run_id = $2 WHERE id = $1', [id, run]);
  } catch (error) {
    console.error(`github: ${(error as Error).message}`);
    // Refused: nothing started. Anything else may have reached GitHub, and
    // then the run is found by its name.
    if (error instanceof GitHubError && error.code === 'github_refused') {
      await finish(db, id, 'github_refused', null);
      return { refused: 'github_refused' };
    }
  }
  return { id };
}

// A new server's own files go to git. Only it knows whether they are there.
export async function startFirstSave(db: Db, asking: Asking, serverId: unknown): Promise<AskedComponent> {
  const who = await allowed(db, asking, serverId);
  if ('refused' in who) return who;
  const setup = await ask(who.server.id, 'setup.get', {});
  if (!setup.ok) return { refused: setup.code };
  if (!setup.result.fresh || setup.result.git !== 'connected') return { refused: 'changed' };
  // Else it would go to one repository, and the server would read another.
  if ((await connection(db)).repository?.toLowerCase() !== setup.result.repository.toLowerCase()) return { refused: 'other_repository' };
  return begin(db, who.admin, who.server, { wanted: true, version: '' }, { action: 'first-save', app: 'panel', version: '', expect: '', before: {}, detail: {} });
}

const same = (a: Data | undefined, b: Data | undefined) => {
  const sorted = (one: Data | undefined) => JSON.stringify(Object.entries((one && 'values' in one ? one.values : one) ?? {}).sort(([x], [y]) => (x < y ? -1 : 1)));
  return sorted(a) === sorted(b);
};

// What the server has now, to undo it, and the words for the history.
async function settingsChange(server: ServerView, component: Component, values: Values, undoing: boolean): Promise<{ before: Data; detail: object } | { refused: string }> {
  const now = await readSettings(server, component.name);
  if ('refused' in now) return now;
  const of = new Map(now.settings.map((one): [string, Setting] => [one.key, one]));
  const before: { values: Values } = { values: {} };
  const settings = [];
  for (const [key, value] of Object.entries(values)) {
    const setting = of.get(key);
    if (!setting) return { refused: 'locked' };
    if (value !== null && misfit(setting, value) && !undoing) return { refused: 'bad_value' };
    before.values[key] = setting.value;
    settings.push({ title: setting.title, from: shown(setting, setting.value), to: shown(setting, value) });
  }
  if (!undoing && Object.entries(values).every(([key, value]) => before.values[key] === value)) return { refused: 'changed' };
  return { before, detail: { app: component.title, settings } };
}

async function readSettings(server: ServerView | undefined, app: string): Promise<Result<'settings.get'> | { refused: string }> {
  if (!server?.reachable) return { refused: 'not_reachable' };
  if (!server.report?.operations.includes('settings.get')) return { refused: 'settings_too_old' };
  const now = await ask(server.id, 'settings.get', { app });
  return now.ok ? now.result : { refused: now.code };
}
export type SettingsView = { settings: Setting[]; secrets: (Secret & { changedAt: string | null })[]; recipient: string; problem: string; now: number };
export async function settingsOf(db: Db, serverId: string, app: string): Promise<SettingsView | { refused: string }> {
  const read = await readSettings(await byId(db, serverId), app);
  if ('refused' in read) return read;
  const changes = await db.query<{ key: string; at: Date }>(
    `SELECT data->>'key' AS key, max(finished_at) AS at FROM component_changes
     WHERE server_id = $1 AND app = $2 AND action IN ('secret', 'secret-undo') AND result = 'done' GROUP BY 1`, [serverId, app]);
  const at = new Map(changes.map((one) => [one.key, one.at.toISOString()]));
  // `now`: a computer's own clock may be wrong, and a secret counts for 15 minutes.
  return { ...read, secrets: read.secrets.map((one) => ({ ...one, changedAt: at.get(one.key) ?? null })), now: Date.now() };
}

async function finish(db: Db, id: string, result: string, step: string | null) {
  const at = new Date();
  await db.query('UPDATE component_changes SET result = $2, failed_step = $3, finished_at = $4 WHERE id = $1', [id, result, step, at]);
  await db.query('UPDATE audit_log SET result = $2, finished_at = $3 WHERE operation_id = $1', [id, result, at]);
}

// --- following it ------------------------------------------------------------------

export const STEPS = ['allow', 'write', 'deploy', 'stop', 'save'] as const;
export type StepName = (typeof STEPS)[number];
export type Step = { name: StepName; state: 'waiting' | 'queued' | 'running' | 'done' | 'failed'; startedAt: string | null };
type Row = {
  id: string; server_id: string; app: string; action: Action; data: object; before: object; version: string; was_on: boolean; was_version: string;
  asked_at: Date; run_id: string | null; attempt: number; result: string | null; failed_step: StepName | null; finished_at: Date | null;
};
export type ChangeView = {
  id: string; app: string; action: Action; version: string; askedAt: string; finishedAt: string | null;
  result: string | null; failedStep: StepName | null; steps: Step[]; url: string | null; log: string[]; silent: boolean;
  undo: { action: Action; version: string; data?: Data } | null;
  again: boolean; // the step that failed can be repeated
  program: string | null; // the machine user that is added
  // The one that is in git since before, when this one never got there.
  standing: Pick<ChangeView, 'id' | 'action' | 'version' | 'result' | 'failedStep' | 'undo'> | null;
};

// "change / deploy / deploy" is a job of our step "deploy".
function stepsOf(jobs: Job[], { action, app }: Pick<Row, 'action' | 'app'>): { steps: Step[]; jobOf: Map<StepName, Job> } {
  const jobOf = new Map<StepName, Job>();
  for (const job of jobs) {
    const name = STEPS.find((step) => job.name.split(' / ')[1] === step);
    if (name) jobOf.set(name, job);
  }
  const steps = STEPS.flatMap((name): Step[] => {
    const job = jobOf.get(name);
    if (name === 'save' && (!job || job.conclusion === 'skipped')) return []; // nothing to save
    if (name === 'stop' && !(action === 'off' && SWITCHES.includes(app))) return [];
    const state = !job || job.conclusion === 'skipped' ? 'waiting'
      : job.status === 'completed' ? (job.conclusion === 'success' ? 'done' : 'failed')
      : job.status === 'in_progress' ? 'running' : 'queued';
    return [{ name, state, startedAt: state === 'running' ? job?.started_at ?? null : null }];
  });
  return { steps, jobOf };
}

type Seen = { at: number; steps: Step[]; url: string | null; log: string[]; silent: boolean; reading?: Promise<void> };
const shared = globalThis as { panelRuns?: Map<string, Seen> };
function seenOf(id: string): Seen {
  const all = (shared.panelRuns ??= new Map());
  let seen = all.get(id);
  if (!seen) {
    if (all.size >= 100) all.delete(all.keys().next().value!);
    all.set(id, (seen = { at: 0, steps: [], url: null, log: [], silent: false }));
  }
  return seen;
}

// The part of a failed job's log that says why: 30 lines, up to the error.
// After it a deploy starts the old version again and sums up, and the job
// cleans up.
export function excerpt(log: string[]): string[] {
  const failed = log.findIndex((line) => line.startsWith('##[error]'));
  const step = failed < 0 ? log : log.slice(0, failed + 1);
  const summary = step.findLastIndex((line) => line.includes('ERROR: '));
  let end = step.length;
  if (/ERROR: (deploy failed|core \S+ check failed)/.test(step[summary] ?? '')) {
    const again = step.findIndex((line) => /WARN: start with core \S+ failed/.test(line));
    const cause = step.slice(0, again < 0 ? summary : again).findLastIndex((line) => line.includes('ERROR: '));
    if (cause >= 0) end = cause + 1;
  }
  return step.slice(Math.max(0, end - 30), end);
}

// Asks GitHub how it goes, and writes down when it ended.
async function look(db: Db, row: Row): Promise<void> {
  const seen = seenOf(row.id);
  if (seen.reading) return seen.reading;
  const ended = row.result !== null && row.result !== 'unconfirmed';
  if (Date.now() - seen.at < AGAIN_MS || (ended && seen.at > 0)) return;
  seen.reading = (async () => {
    try {
      const age = Date.now() - row.asked_at.getTime();
      let run = row.run_id;
      if (!run) {
        run = String((await findRun(db, row.id)) ?? '');
        if (!run) {
          if (age > START_MS && row.result === null) await finish(db, row.id, 'not_started', null);
          return;
        }
        await db.query('UPDATE component_changes SET run_id = $2 WHERE id = $1', [row.id, run]);
      }
      const now = await readRun(db, run);
      if (now.run.run_attempt < row.attempt) return; // repeated a moment ago
      const { steps, jobOf } = stepsOf(now.jobs, row);
      Object.assign(seen, { steps, url: now.run.html_url, silent: false });
      const failed = [...jobOf].find(([, job]) => job.conclusion !== null && !['success', 'skipped'].includes(job.conclusion));
      if (failed?.[1].conclusion === 'failure') seen.log = excerpt(await readLog(db, failed[1].id).catch(() => []));
      if (ended) return;
      if (now.run.status !== 'completed') {
        if (age > LOST_MS && row.result === null) await finish(db, row.id, 'unconfirmed', null);
        // A runner that is off would do it whenever it comes back. How it
        // ended is read next time: it may have started just now.
        if (steps[0].state === 'queued' && age > RUNNER_MS) await cancelRun(db, run);
      } else if (now.run.conclusion === 'success') await finish(db, row.id, 'done', null);
      else if (failed?.[0] === 'allow' && failed[1].conclusion === 'cancelled' && age > RUNNER_MS) await finish(db, row.id, 'no_runner', 'allow');
      // A newer deploy took this one's place in the line, and brings it too.
      // Or someone cancelled it on GitHub: from here it looks the same.
      else if (failed?.[0] === 'deploy' && failed[1].conclusion === 'cancelled' && !failed[1].runner_id) await finish(db, row.id, 'replaced', 'deploy');
      else await finish(db, row.id, failed?.[1].conclusion === 'failure' || !failed ? 'failed' : 'cancelled', failed?.[0] ?? null);
    } catch (error) {
      seen.silent = true;
      console.error(`github: ${(error as Error).message}`);
      if (row.result === null && Date.now() - row.asked_at.getTime() > LOST_MS) await finish(db, row.id, 'unconfirmed', null);
    } finally {
      seen.at = Date.now();
      seen.reading = undefined;
    }
  })();
  return seen.reading;
}

const recent = (db: Db, serverId: string): Promise<Row[]> =>
  db.query<Row>('SELECT * FROM component_changes WHERE server_id = $1 ORDER BY asked_at DESC LIMIT 50', [serverId]);
const newest = async (db: Db, serverId: string): Promise<Row | undefined> => (await recent(db, serverId))[0];
// The last one that got as far as git, or may have. One that was refused
// before doesn't take the place of a failed one there.
const inGit = (rows: Row[]) => rows.find((row) => row.result === null || row.result === 'done' || row.result === 'unconfirmed' || wasSaved(row));

const inverse = (row: Row): ChangeView['undo'] =>
  row.action === 'machine-add' || row.action === 'first-save' || row.action === 'email' ? null : // removed on its own page, only adds, or is set again
  row.action === 'set' ? { action: 'set', version: '', data: row.before as Data } :
  !switches(row.action) ? { action: 'secret-undo', version: '', data: { key: (row.data as { key: string }).key, change: row.id } } :
  !row.was_on ? { action: 'off', version: '' } : row.action === 'off' ? { action: 'on', version: row.was_version } : { action: 'version', version: row.was_version };

// Until "write" worked nothing changed, so there is nothing to undo. When it
// was cancelled in the middle, nobody knows.
const wasSaved = ({ result, failed_step }: Row) =>
  result !== null && (failed_step === 'deploy' || failed_step === 'stop' || failed_step === 'save' || (failed_step === 'write' && result === 'cancelled'));

// A machine user is made before "write". Its password waits on GitHub.
const canRepeat = (row: Row) => wasSaved(row) || (row.action === 'machine-add' && row.failed_step === 'write');

// The newest change of a server, or null. Waits for GitHub only so long: then
// it says what is known, and the next question has the rest.
export async function newestChange(db: Db, serverId: string, wait = 4_000): Promise<ChangeView | null> {
  let row = await newest(db, serverId);
  if (!row) return null;
  await Promise.race([look(db, row), new Promise((resolve) => setTimeout(resolve, wait))]);
  const rows = await recent(db, serverId);
  row = rows[0];
  const before = inGit(rows);
  const { steps, url, log, silent } = seenOf(row.id);
  return {
    id: row.id, app: row.app, action: row.action, version: row.version, askedAt: row.asked_at.toISOString(), finishedAt: row.finished_at?.toISOString() ?? null,
    result: row.result, failedStep: row.failed_step, steps, url, silent, log: row.result && row.result !== 'done' ? log : [],
    undo: wasSaved(row) || (row.result === 'done' && !switches(row.action)) ? inverse(row) : null,
    again: row.result !== 'done' && canRepeat(row), program: row.action === 'machine-add' ? (row.data as { name: string }).name : null,
    standing: before && before !== row && wasSaved(before) ? { id: before.id, action: before.action, version: before.version, result: before.result, failedStep: before.failed_step, undo: inverse(before) } : null,
  };
}

// So that a change ends in the history also when nobody looks.
export async function followChanges(db: Db): Promise<void> {
  for (const row of await db.query<Row>('SELECT * FROM component_changes WHERE result IS NULL')) await look(db, row);
}

export async function stopChange(db: Db, asking: Asking, serverId: unknown): Promise<{ refused?: string }> {
  const who = await allowed(db, asking, serverId);
  if ('refused' in who) return who;
  const row = await newest(db, who.server.id);
  if (!row?.run_id || row.result !== null) return { refused: 'changed' };
  const seen = seenOf(row.id);
  await seen.reading;
  seen.at = 0;
  await look(db, row);
  if (seen.silent) return { refused: 'github_down' };
  // Later than this, stopping would leave a server half-way.
  if (seen.steps[0]?.state !== 'queued') return { refused: 'changed' };
  try { await cancelRun(db, row.run_id); } catch (error) { return { refused: error instanceof GitHubError ? error.code : 'github_down' }; }
  seen.at = 0; // how it ended comes from GitHub
  return {};
}

// Again from the step that failed. What worked is not done twice.
export async function repeatChange(db: Db, asking: Asking, serverId: unknown): Promise<{ refused?: string }> {
  const who = await allowed(db, asking, serverId);
  if ('refused' in who) return who;
  const row = await newest(db, who.server.id);
  if (!row?.run_id || !canRepeat(row)) return { refused: 'changed' };
  try { await repeatRun(db, row.run_id); } catch (error) { return { refused: error instanceof GitHubError ? error.code : 'github_down' }; }
  await db.query('UPDATE component_changes SET result = NULL, failed_step = NULL, finished_at = NULL, attempt = attempt + 1, asked_at = $2 WHERE id = $1', [row.id, new Date()]);
  await addEntry(db.query, { at: new Date(), actor: who.admin, action: 'component.again', serverId: who.server.id, detail: { app: row.app } });
  shared.panelRuns?.delete(row.id);
  return {};
}

export async function readPending(db: Db, serverId: string): Promise<Pending | { refused: string }> {
  const server = await byId(db, serverId);
  if (!server?.reachable) return { refused: 'not_reachable' };
  if (!server.report?.operations.includes('deploy.pending')) return { refused: 'too_old' };
  const pending = await ask(serverId, 'deploy.pending', {});
  return pending.ok ? pending.result : { refused: pending.code };
}
