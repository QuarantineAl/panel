// How far a new server's first setup is. The server knows, not the panel.
import type { Db } from './db.ts';
import { ask } from './operations.ts';
import type { Result } from './messages.ts';
import { listServers } from './servers.ts';

export type FirstSetup = Omit<Result<'setup.get'>, 'fresh' | 'recipient'>;

// Null: there is nothing to show. An older server doesn't know the question,
// and one that was set up by hand has its own way.
export async function firstSetup(db: Db, serverId: string): Promise<FirstSetup | null> {
  const server = (await listServers(db, new Date())).find(({ id }) => id === serverId);
  if (!server?.reachable || !server.report?.operations.includes('setup.get')) return null;
  const reply = await ask(serverId, 'setup.get', {});
  if (!reply.ok || !reply.result.fresh) return null;
  const { fresh, recipient, ...setup } = reply.result;
  return setup;
}
