// The panel's own rules for changes. The server checks again, by its own.
import { z } from 'zod';
import { mustType } from './confirm.ts';
import type { Db } from './db.ts';
import { addEntry } from './history.ts';
import { confirmAdmin, verifyAdmin, type Refusal } from './identity.ts';
import { CHANGES, type App, type ChangeOp, type Person, type Signup } from './messages.ts';
import { ask, describe, startChange } from './operations.ts';
import { listServers, type ServerView } from './servers.ts';

export const PAGE = 50;
export type Group = 'team' | 'apps';
export type Asking = { authorization: string | null; accessToken: string | null };
export type Asked = { id: string } | { refused: Refusal | 'typed' | 'bad_request' | 'not_allowed' | 'too_old' | 'not_reachable' | 'no_email' };

const find = async (db: Db, id: string): Promise<ServerView | undefined> => (await listServers(db, new Date())).find((one) => one.id === id);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function requestChange(db: Db, asking: Asking, serverId: unknown, op: unknown, args: unknown, typed: unknown): Promise<Asked> {
  const admin = await verifyAdmin(asking.authorization);
  if (typeof admin === 'string') return { refused: admin };
  if (typeof op !== 'string' || !Object.hasOwn(CHANGES, op) || op === 'github.create') return { refused: 'bad_request' };
  const change = op as ChangeOp;
  if (change === 'smtp.test' && !admin.email) return { refused: 'no_email' };
  const parsed = CHANGES[change].args.safeParse(change === 'smtp.test' ? { email: admin.email } : args);
  const id = z.uuid().safeParse(serverId);
  if (!parsed.success || !id.success) return { refused: 'bad_request' };
  const server = await find(db, id.data);
  if (!server?.reachable || !server.report) return { refused: 'not_reachable' };

  const confirmed = await confirmAdmin(asking.authorization, asking.accessToken);
  if (typeof confirmed === 'string') {
    // Someone whose role is gone tried it: that belongs in the history.
    if (confirmed === 'no-role') await addEntry(db.query, { at: new Date(), actor: admin, action: change, serverId: server.id, result: 'no_role', ...describe(parsed.data) });
    return { refused: confirmed };
  }
  if (!server.report.operations.includes(change)) return { refused: 'too_old' };
  if (server.report.access === 'view' || (!/^(person|signup)\./.test(change) && server.report.access !== 'manage')) return { refused: 'not_allowed' };
  const needed = mustType(change, parsed.data as object, server.environment);
  if (needed !== null && !(typeof typed === 'string' && same(typed, needed))) return { refused: 'typed' };
  const title = change === 'app.restart' ? server.report.components.find(({ name }) => name === (parsed.data as { app: string }).app)?.title : undefined;
  return { id: await startChange(db, server.id, change, parsed.data as never, confirmed, title) };
}

export type PeopleView = { people: Person[]; total: number };
export type SetupView = { apps: App[] | null; signup: Signup | null }; // null: could not be read
export type Refused = { refused: string };

async function canRead(db: Db, serverId: string): Promise<Refused | null> {
  const server = await find(db, serverId);
  if (!server?.reachable) return { refused: 'not_reachable' };
  return server.report?.operations.includes('people.list') ? null : { refused: 'too_old' };
}

export async function readPeople(db: Db, serverId: string, page: { group: Group; search: string; offset: number }): Promise<PeopleView | Refused> {
  const refused = await canRead(db, serverId);
  if (refused) return refused;
  const list = await ask(serverId, 'people.list', { ...page, limit: PAGE });
  return list.ok ? list.result : { refused: list.code };
}

export async function readSetup(db: Db, serverId: string): Promise<SetupView | Refused> {
  const refused = await canRead(db, serverId);
  if (refused) return refused;
  const [apps, signup] = await Promise.all([ask(serverId, 'people.apps', {}), ask(serverId, 'signup.get', {})]);
  return { apps: apps.ok ? apps.result.apps : null, signup: signup.ok ? signup.result : null };
}
