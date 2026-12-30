// What a deploy would bring to a server: merged, and not on it yet.
import { z } from 'zod';
import { readPending } from '../../../lib/components.ts';
import { getDb } from '../../../lib/db.ts';
import { NO_STORE, turnedAway } from '../../../lib/guard.ts';

export async function GET(request: Request): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const server = z.uuid().safeParse(new URL(request.url).searchParams.get('server'));
  if (!server.success) return new Response(null, { status: 400, headers: NO_STORE });
  return Response.json(await readPending(getDb(), server.data), { headers: NO_STORE });
}
