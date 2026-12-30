// The panel's own rules for changes. The server checks again, by its own.
import { z } from 'zod';
import type { Db } from './db.ts';
import { addEntry } from './history.ts';
import { confirmAdmin, verifyAdmin, type Refusal } from './identity.ts';
import { CHANGES, type App, type ChangeOp, type Person, type Signup } from './messages.ts';
import { ask, describe, startChange } from './operations.ts';
import { listServers, type ServerView } from './servers.ts';

export const PAGE = 50;
export type Group = 'team' | 'apps';
export type Asking = { authorization: string | null; accessToken: string | null };
export type Asked = { id: string } | { refused: Refusal | 'typed' | 'bad_request' | 'not_allowed' | 'too_old' | 'not_reachable' };

const find = async (db: Db, id: string): Promise<ServerView | undefined> => (await listServers(db, new Date())).find((one) => one.id === id);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// What someone must type first: null when nothing.
export function mustType(op: ChangeOp, args: { email?: string; open?: boolean }, environment: string): string | null {
  if (op === 'person.remove') return args.email ?? '';
  if (op === 'signup.set' && args.open && environment === 'prod') return environment;
  return null;
}

export async function requestChange(db: Db, asking: Asking, serverId: unknown, op: unknown, args: unknown, typed: unknown): Promise<Asked> {
  const admin = await verifyAdmin(asking.authorization);
  if (typeof admin === 'string') return { refused: admin };
  if (typeof op !== 'string' || !Object.hasOwn(CHANGES, op)) return { refused: 'bad_request' };
  const change = op as ChangeOp;
  const parsed = CHANGES[change].args.safeParse(args);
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
  if (server.report.access === 'view') return { refused: 'not_allowed' };
  const needed = mustType(change, parsed.data, server.environment);
  if (needed !== null && !(typeof typed === 'string' && same(typed, needed))) return { refused: 'typed' };
  return { id: await startChange(db, server.id, change, parsed.data as never, confirmed) };
}

export type PeopleView = { people: Person[]; total: number; apps: App[] | null; signup: Signup | null };

// One page of people. The first also has the apps' roles and sign-up; the
// people show even when those can't be read.
export async function readPeople(db: Db, serverId: string, { group, search, offset }: { group: Group; search: string; offset: number }): Promise<PeopleView | { refused: string }> {
  const server = await find(db, serverId);
  if (!server?.reachable) return { refused: 'not_reachable' };
  if (!server.report?.operations.includes('people.list')) return { refused: 'too_old' };
  const [list, apps, signup] = await Promise.all([
    ask(serverId, 'people.list', { group, search, offset, limit: PAGE }),
    offset === 0 ? ask(serverId, 'people.apps', {}) : null,
    offset === 0 ? ask(serverId, 'signup.get', {}) : null,
  ]);
  if (!list.ok) return { refused: list.code };
  return { ...list.result, apps: apps?.ok ? apps.result.apps : null, signup: signup?.ok ? signup.result : null };
}
