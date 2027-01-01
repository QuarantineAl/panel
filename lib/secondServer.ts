// Adding a second server: one command for an empty machine, and the code it
// asks for. Only dev can be added: prod keeps a panel of its own, so that
// someone who got into another server can't reach it from there.
import { z } from 'zod';
import type { Db } from './db.ts';
import type { Admin } from './identity.ts';
import { createJoinCode } from './joinCode.ts';
import { listServers } from './servers.ts';
import { panelUrl } from './settings.ts';

const NAME = 'dev';
const MINUTES = 60; // setup asks for the code at its end
const INSTALL = 'https://raw.githubusercontent.com/QuarantineAl/platform/main/install.sh';
// Like the check in `quarantine setup`. Strict: it goes into a command.
const address = z.string().trim().toLowerCase().max(253).regex(/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);

// Platform 1.41.0 is the first whose setup can join a panel.
function canJoin(version: string): boolean {
  const [, major, minor] = /^(\d{1,4})\.(\d{1,4})\.\d{1,4}$/.exec(version) ?? [];
  return major !== undefined && (Number(major) > 1 || (Number(major) === 1 && Number(minor) >= 41));
}

export type NoServer = 'bad_address' | 'name_taken' | 'address_taken' | 'no_prod' | 'not_reachable' | 'too_old';
export async function newServer(db: Db, actor: Admin, typed: unknown, now: Date): Promise<{ command: string; code: string } | { problem: NoServer }> {
  const domain = address.safeParse(typed);
  if (!domain.success) return { problem: 'bad_address' };
  const servers = await listServers(db, now);
  const prod = servers.find(({ environment }) => environment === 'prod');
  if (!prod) return { problem: 'no_prod' };
  // One that never called stopped while it joined, and can try again.
  const there = servers.filter(({ lastSeenAt, environment }) => lastSeenAt || environment !== NAME);
  if (there.some(({ environment }) => environment === NAME)) return { problem: 'name_taken' };
  if (there.some((server) => server.domain === domain.data)) return { problem: 'address_taken' };
  if (!prod.reachable || !prod.report) return { problem: 'not_reachable' };
  // The release that the organization's repository pins, or both would differ.
  const version = prod.report.core_version;
  if (!canJoin(version)) return { problem: 'too_old' };
  const code = await createJoinCode(db, actor, now, { minutes: MINUTES, environment: NAME });
  return { command: `curl -fsSL ${INSTALL} | sudo bash -s -- --setup --version ${version} --join ${panelUrl()} --domain ${domain.data}`, code };
}
