// One page of a server's people, or (`setup`) its apps' roles and sign-up,
// which take longer and rarely change. A POST because of the search: an address
// ends up in logs, and people search by name and email.
import { z } from 'zod';
import { getDb } from '../../../lib/db.ts';
import { NO_STORE, turnedAway } from '../../../lib/guard.ts';
import { readJson } from '../../../lib/http.ts';
import { readPeople, readSetup } from '../../../lib/people.ts';

const server = z.uuid();
const bodySchema = z.union([z.object({ server, setup: z.literal(true) }), z.object({
  server, group: z.enum(['team', 'apps']), search: z.string().trim().max(100).regex(/^\P{Cc}*$/u), offset: z.number().int().min(0).max(1_000_000),
})]);

export async function POST(request: Request): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const body = bodySchema.safeParse(await readJson(request, 4096));
  if (!body.success) return new Response(null, { status: 400, headers: NO_STORE });
  const { server: id, ...page } = body.data;
  return Response.json('setup' in page ? await readSetup(getDb(), id) : await readPeople(getDb(), id, page), { headers: NO_STORE });
}
