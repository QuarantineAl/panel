// Accounts for programs ("machine users") of one server. Adding one goes
// through git (lib/components.ts), because its password has to be saved.
import type { Db } from './db.ts';
import type { App, Machine } from './messages.ts';
import { ask } from './operations.ts';
import type { Refused } from './people.ts';
import { listServers } from './servers.ts';

// `users`: the apps that can get a new one's password. `apps`: null when
// their roles could not be read.
export type MachinesView = { machines: Machine[]; users: string[]; apps: App[] | null };

export async function readMachines(db: Db, serverId: string): Promise<MachinesView | Refused> {
  const server = (await listServers(db, new Date())).find(({ id }) => id === serverId);
  if (!server?.reachable) return { refused: 'not_reachable' };
  if (!server.report?.operations.includes('machine.list')) return { refused: 'too_old' };
  const [list, apps] = await Promise.all([ask(serverId, 'machine.list', {}), ask(serverId, 'people.apps', {})]);
  return list.ok ? { ...list.result, apps: apps.ok ? apps.result.apps : null } : { refused: list.code };
}
