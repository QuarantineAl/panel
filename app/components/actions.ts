'use server';
import { headers } from 'next/headers';
import { repeatChange, requestComponent, stopChange, type AskedComponent, type ComponentRequest } from '../../lib/components.ts';
import { getDb } from '../../lib/db.ts';

const asking = async () => {
  const sent = await headers();
  return { authorization: sent.get('authorization'), accessToken: sent.get('x-forwarded-access-token') };
};

// How it goes is at /api/components?server=<id>.
export async function changeComponent(serverId: string, request: ComponentRequest, typed?: string): Promise<AskedComponent> {
  return requestComponent(getDb(), await asking(), serverId, request, typed);
}
export async function stop(serverId: string): Promise<{ refused?: string }> {
  return stopChange(getDb(), await asking(), serverId);
}
export async function repeat(serverId: string): Promise<{ refused?: string }> {
  return repeatChange(getDb(), await asking(), serverId);
}
