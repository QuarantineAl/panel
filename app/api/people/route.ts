// One page of a server's people. A POST because of the search: an address
// ends up in logs, and people search by name and email.
import { z } from 'zod';
import { getDb } from '../../../lib/db.ts';
import { NO_STORE, turnedAway } from '../../../lib/guard.ts';
import { readJson } from '../../../lib/http.ts';
import { readPeople } from '../../../lib/people.ts';

const bodySchema = z.object({
  server: z.uuid(), group: z.enum(['team', 'apps']), search: z.string().trim().max(100).regex(/^\P{Cc}*$/u), offset: z.number().int().min(0).max(1_000_000),
});

export async function POST(request: Request): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const body = bodySchema.safeParse(await readJson(request, 4096));
  if (!body.success) return new Response(null, { status: 400, headers: NO_STORE });
  const { server, ...page } = body.data;
  return Response.json(await readPeople(getDb(), server, page), { headers: NO_STORE });
}
