'use server';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { getDb } from '../../lib/db.ts';
import { disconnect, finishInstall, organizationName, startConnect } from '../../lib/github.ts';
import { confirmAdmin, verifyAdmin, type Admin } from '../../lib/identity.ts';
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

export async function removeServer(id: string): Promise<void> {
  const actor = await admin();
  await revokeServer(getDb(), z.uuid().parse(id), actor, new Date());
  revalidatePath('/servers');
}

// GitHub gets the panel's app, so the role must be there right now.
async function sureAdmin(): Promise<Admin | null> {
  const sent = await headers();
  const who = await confirmAdmin(sent.get('authorization'), sent.get('x-forwarded-access-token'));
  return typeof who === 'string' ? null : who;
}
export async function connectGitHub(organization: string): Promise<{ action: string; manifest: string } | { problem: string }> {
  const actor = await sureAdmin();
  if (!actor) return { problem: 'not_allowed' };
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
