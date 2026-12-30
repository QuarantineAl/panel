'use server';
import { headers } from 'next/headers';
import { getDb } from '../../lib/db.ts';
import { requestChange, type Asked } from '../../lib/people.ts';

// Asks a server for a change. `typed` is what the person had to type to
// confirm it. How it ends is at /api/changes/<id>.
export async function change(serverId: string, op: string, args: object, typed?: string): Promise<Asked> {
  const sent = await headers();
  return requestChange(getDb(), { authorization: sent.get('authorization'), accessToken: sent.get('x-forwarded-access-token') }, serverId, op, args, typed);
}
