// A new server's first setup. How far it is, the server and GitHub know, so
// that it goes on where it was after a closed browser.
import { z } from 'zod';
import type { Db } from './db.ts';
import { newestChange, startFirstSave, type ChangeView } from './components.ts';
import { appProblem, connection, installUrl, isCode, startServerConnect, takeState, type AppForm, type Connection } from './github.ts';
import { confirmAdmin, type Admin } from './identity.ts';
import { ask, changeState, startChange } from './operations.ts';
import type { Result } from './messages.ts';
import type { Asking } from './people.ts';
import { listServers, type ServerView } from './servers.ts';
import { panelUrl } from './settings.ts';

export type FirstSetup = Omit<Result<'setup.get'>, 'fresh'> & {
  installUrl: string | null; // of the server's app, unless there is a problem with it
  appProblem?: string | null;
  panel: Connection;
  save: ChangeView | null; // of this server's files, in git
  mail: ChangeView | null; // of its mail server
  aside: string[]; // steps that can wait, and do
  recipient: string; // the server's public key
};

const find = async (db: Db, id: string): Promise<ServerView | undefined> => (await listServers(db, new Date())).find((one) => one.id === id);

// Null: there is nothing to show. An older server doesn't know the question,
// and one that was set up by hand has its own way.
export async function firstSetup(db: Db, serverId: string): Promise<FirstSetup | null | 'no_answer'> {
  const server = await find(db, serverId);
  if (!server?.reachable || !server.report?.operations.includes('setup.get')) return null;
  const reply = await ask(serverId, 'setup.get', {});
  if (!reply.ok) return 'no_answer';
  if (!reply.result.fresh) return null;
  const { fresh, ...setup } = reply.result;
  const waits = setup.git === 'app';
  const [panel, change, aside, wrong] = await Promise.all([connection(db), newestChange(db, serverId),
    db.query<{ step: string }>('SELECT step FROM setup_steps WHERE server_id = $1 ORDER BY step', [serverId]),
    waits ? appProblem(setup.app) : null]);
  // Older ones are of a server that was at this address before.
  const of = (action: string) => (change?.action === action && Date.parse(change.askedAt) >= server.joinedAt.getTime() ? change : null);
  return { ...setup, installUrl: waits && !wrong ? installUrl(setup.app) : null, appProblem: wrong, panel, save: of('first-save'), mail: of('email'), aside: aside.map(({ step }) => step) };
}

export const saveFirst = startFirstSave;

// Puts a step off, or takes it up again. Nothing changes on the server.
const WAITING = z.enum(['email', 'backups', 'apps', 'server']);
export async function setAside(db: Db, asking: Asking, serverId: unknown, step: unknown, aside: boolean): Promise<{ refused?: string }> {
  const admin = await confirmAdmin(asking.authorization, asking.accessToken);
  if (typeof admin === 'string') return { refused: admin };
  const id = z.uuid().safeParse(serverId);
  const which = WAITING.safeParse(step);
  if (!which.success || !id.success || !await find(db, id.data)) return { refused: 'bad_request' };
  if (aside) await db.query('INSERT INTO setup_steps (server_id, step, set_aside_by, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [id.data, which.data, admin.id, new Date()]);
  else await db.query('DELETE FROM setup_steps WHERE server_id = $1 AND step = $2', [id.data, which.data]);
  return {};
}

// Where GitHub's answer for the panel's app is shown: on the page of a server
// that is being set up, or where the panel is connected otherwise.
export async function homeAfterGitHub(db: Db, problem?: string | null): Promise<string> {
  const may = (await listServers(db, new Date())).filter(({ reachable, report }) => reachable && report?.access === 'manage' && report.operations.includes('github.create'));
  const found = await Promise.all(may.map(async ({ id }) => {
    const reply = await ask(id, 'setup.get', {});
    return reply.ok && reply.result.fresh && reply.result.git !== 'saved';
  }));
  const server = may.find((_, i) => found[i]);
  const query = new URLSearchParams({ ...(server && { server: server.environment }), ...(problem && { github: problem }) }).toString();
  return `${panelUrl()}/${server ? '' : 'servers'}${query && `?${query}`}`;
}

// --- the server's own app on GitHub ------------------------------------------------

// `replaces`: the app that the page showed. An old page must not make another
// one, which would take the place of the one that is in use.
export async function startServerApp(db: Db, admin: Admin, serverId: string, organization: string, replaces = ''): Promise<AppForm | { problem: string }> {
  const server = await find(db, serverId);
  if (!server?.reachable || !server.report) return { problem: 'not_reachable' };
  if (!server.report.operations.includes('github.create')) return { problem: 'too_old' };
  if (server.report.access !== 'manage') return { problem: 'not_manage' };
  const now = await ask(serverId, 'setup.get', {});
  if (!now.ok) return { problem: now.code };
  const { fresh, git, app } = now.result;
  if (!fresh || (git !== 'local' && git !== 'app')) return { problem: 'already_connected' };
  if ((git === 'app' ? app : '') !== replaces) return { problem: 'app_changed' };
  return startServerConnect(db, admin, organization, server);
}

const WAIT_MS = 45_000; // under the 60 s of the proxy in front

// GitHub sends the person back with a code. The server fetches its key with
// it, so the key is never here. The answer is where the person goes next.
export async function finishServerApp(db: Db, admin: Admin, code: string, state: string): Promise<string> {
  const back = (problem: string, environment?: string) => `${panelUrl()}/?${new URLSearchParams({ ...(environment && { server: environment }), github: problem })}`;
  const asked = await takeState(db, admin, state, true);
  const server = asked && await find(db, asked.server_id!);
  if (!server) return homeAfterGitHub(db, 'not_created');
  if (!isCode(code)) return back('not_created', server.environment);
  if (!server.reachable) return back('not_reachable', server.environment);
  const id = await startChange(db, server.id, 'github.create', { organization: asked.organization, code }, admin);
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    const now = await changeState(db, id);
    if (now?.state === 'done') {
      const { slug } = now.result as Result<'github.create'>;
      const wrong = await appProblem(slug);
      return wrong ? back(wrong, server.environment) : installUrl(slug);
    }
    if (now && now.state !== 'waiting') return back(now.code!, server.environment);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return back('unconfirmed', server.environment);
}
