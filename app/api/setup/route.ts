// How far a new server's first setup is, or null.
import { z } from 'zod';
import { getDb } from '../../../lib/db.ts';
import { NO_STORE, turnedAway } from '../../../lib/guard.ts';
import { firstSetup } from '../../../lib/setup.ts';

export async function GET(request: Request): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const server = z.uuid().safeParse(new URL(request.url).searchParams.get('server'));
  if (!server.success) return new Response(null, { status: 400, headers: NO_STORE });
  const setup = await firstSetup(getDb(), server.data);
  if (setup === 'no_answer') return new Response(null, { status: 503, headers: NO_STORE });
  return Response.json({ setup }, { headers: NO_STORE });
}
