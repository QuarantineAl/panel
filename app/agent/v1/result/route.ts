// An agent brings back its server's reply.
import { z } from 'zod';
import { getDb } from '../../../../lib/db.ts';
import { bearer, readJson } from '../../../../lib/http.ts';
import { finish } from '../../../../lib/operations.ts';
import { serverOfToken } from '../../../../lib/servers.ts';

const MAX_BYTES = 1024 * 1024;
const bodySchema = z.object({ id: z.uuid(), reply: z.unknown() });

export async function POST(request: Request): Promise<Response> {
  const serverId = await serverOfToken(getDb(), bearer(request));
  if (!serverId) return new Response(null, { status: 401 });
  const json = await readJson(request, MAX_BYTES);
  if (json === 'too-big') return new Response(null, { status: 413 });
  const body = bodySchema.safeParse(json);
  if (!body.success) return new Response(null, { status: 422 });
  return new Response(null, { status: (await finish(getDb(), serverId, body.data.id, body.data.reply)) ? 204 : 404 });
}
