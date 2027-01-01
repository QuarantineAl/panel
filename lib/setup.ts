// A new server's first setup. How far it is, the server and GitHub know, so
// that it goes on where it was after a closed browser.
import type { Db } from './db.ts';
import { newestChange, startFirstSave, type ChangeView } from './components.ts';
import { connection, installUrl, isCode, startServerConnect, takeState, type AppForm, type Connection } from './github.ts';
import type { Admin } from './identity.ts';
import { ask, changeState, startChange } from './operations.ts';
import type { Result } from './messages.ts';
import { listServers, type ServerView } from './servers.ts';
import { panelUrl } from './settings.ts';

export type FirstSetup = Omit<Result<'setup.get'>, 'fresh' | 'recipient'> & {
  installUrl: string | null; // of the server's app
  panel: Connection;
  save: ChangeView | null; // of this server's files, in git
};

const find = async (db: Db, id: string): Promise<ServerView | undefined> => (await listServers(db, new Date())).find((one) => one.id === id);

// Null: there is nothing to show. An older server doesn't know the question,
// and one that was set up by hand has its own way.
export async function firstSetup(db: Db, serverId: string): Promise<FirstSetup | null> {
  const server = await find(db, serverId);
  if (!server?.reachable || !server.report?.operations.includes('setup.get')) return null;
  const reply = await ask(serverId, 'setup.get', {});
  if (!reply.ok || !reply.result.fresh) return null;
  const { fresh, recipient, ...setup } = reply.result;
  const [panel, change] = await Promise.all([connection(db), newestChange(db, serverId)]);
  return { ...setup, installUrl: /^[a-z0-9-]{1,100}$/.test(setup.app) ? installUrl(setup.app) : null, panel, save: change?.action === 'first-save' ? change : null };
}

export const saveFirst = startFirstSave;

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

export async function startServerApp(db: Db, admin: Admin, serverId: string, organization: string): Promise<AppForm | { problem: string }> {
  const server = await find(db, serverId);
  if (!server?.reachable || !server.report) return { problem: 'not_reachable' };
  if (!server.report.operations.includes('github.create')) return { problem: 'too_old' };
  if (server.report.access !== 'manage') return { problem: 'not_manage' };
  return startServerConnect(db, admin, organization, server);
}

const WAIT_MS = 45_000; // under the 60 s of the proxy in front

// GitHub sends the person back with a code. The server fetches its key with
// it, so the key is never here. The answer is where the person goes next.
export async function finishServerApp(db: Db, admin: Admin, code: string, state: string): Promise<string> {
  const back = (problem: string, environment?: string) => `${panelUrl()}/?${new URLSearchParams({ ...(environment && { server: environment }), github: problem })}`;
  const asked = await takeState(db, admin, state, true);
  const server = asked && await find(db, asked.server_id!);
  if (!server || !isCode(code)) return back('not_created');
  if (!server.reachable) return back('not_reachable', server.environment);
  const id = await startChange(db, server.id, 'github.create', { organization: asked.organization, code }, admin);
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    const now = await changeState(db, id);
    if (now?.state === 'done') return installUrl((now.result as Result<'github.create'>).slug);
    if (now && now.state !== 'waiting') return back(now.code!, server.environment);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return back('unconfirmed', server.environment);
}
