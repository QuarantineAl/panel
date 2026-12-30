'use server';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { getDb } from '../../lib/db.ts';
import { verifyAdmin, type Admin } from '../../lib/identity.ts';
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
