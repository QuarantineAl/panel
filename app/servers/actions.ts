'use server';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { getDb } from '../../lib/db.ts';
import { connection, disconnect, finishInstall, organizationName, startConnect } from '../../lib/github.ts';
import { confirmAdmin, verifyAdmin, type Admin } from '../../lib/identity.ts';
import { newServer, type NoServer } from '../../lib/secondServer.ts';
import { createJoinCode, revokeServer } from '../../lib/servers.ts';

async function admin(): Promise<Admin> {
  const who = await verifyAdmin((await headers()).get('authorization'));
  if (typeof who === 'string') throw new Error('not allowed');
  return who;
}

// The code is only in this answer: it is not stored and cannot be shown again.
export async function newJoinCode(): Promise<string> {
  const actor = await admin();
  return createJoinCode(getDb(), actor, new Date());
}

export async function addServer(domain: string): Promise<{ command: string; code: string } | { problem: NoServer | 'not_allowed' }> {
  const actor = await sureAdmin();
  return actor ? newServer(getDb(), actor, domain, new Date()) : { problem: 'not_allowed' };
}

export async function removeServer(id: string): Promise<void> {
  const actor = await admin();
  await revokeServer(getDb(), z.uuid().parse(id), actor, new Date());
  revalidatePath('/servers');
}

// For what reaches further than this page, the role must be there right now.
async function sureAdmin(): Promise<Admin | null> {
  const sent = await headers();
  const who = await confirmAdmin(sent.get('authorization'), sent.get('x-forwarded-access-token'));
  return typeof who === 'string' ? null : who;
}
export async function connectGitHub(organization: string): Promise<{ action: string; manifest: string } | { problem: string }> {
  const actor = await sureAdmin();
  if (!actor) return { problem: 'not_allowed' };
  // An old page: a second app would take the first one's place.
  if ((await connection(getDb())).state !== 'none') return { problem: 'panel_connected' };
  const name = organizationName.safeParse(organization);
  return name.success ? startConnect(getDb(), actor, name.data) : { problem: 'bad_name' };
}
export async function checkGitHub(): Promise<string | null> {
  const actor = await sureAdmin();
  const problem = actor ? await finishInstall(getDb(), actor) : 'not_allowed';
  revalidatePath('/servers');
  return problem;
}
export async function disconnectGitHub(): Promise<{ problem?: string; url?: string | null }> {
  const actor = await sureAdmin();
  if (!actor) return { problem: 'not_allowed' };
  const url = await disconnect(getDb(), actor);
  revalidatePath('/servers');
  return { url };
}
