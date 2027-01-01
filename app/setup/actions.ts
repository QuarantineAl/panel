'use server';
import { headers } from 'next/headers';
import { z } from 'zod';
import type { AskedComponent } from '../../lib/components.ts';
import { getDb } from '../../lib/db.ts';
import { organizationName, type AppForm } from '../../lib/github.ts';
import { confirmAdmin } from '../../lib/identity.ts';
import { saveFirst, setAside, startServerApp } from '../../lib/setup.ts';

const asking = async () => {
  const sent = await headers();
  return { authorization: sent.get('authorization'), accessToken: sent.get('x-forwarded-access-token') };
};

export async function connectServer(serverId: string, organization: string, replaces = ''): Promise<AppForm | { problem: string }> {
  const { authorization, accessToken } = await asking();
  const admin = await confirmAdmin(authorization, accessToken);
  if (typeof admin === 'string') return { problem: 'not_allowed' };
  const name = organizationName.safeParse(organization);
  return name.success ? startServerApp(getDb(), admin, z.uuid().parse(serverId), name.data, String(replaces)) : { problem: 'bad_name' };
}
export async function aside(serverId: string, step: string, on: boolean): Promise<{ refused?: string }> {
  return setAside(getDb(), await asking(), serverId, step, on === true);
}
export async function saveFiles(serverId: string): Promise<AskedComponent> {
  return saveFirst(getDb(), await asking(), serverId);
}
