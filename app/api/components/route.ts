// The newest change of a server's components, and whether GitHub is connected.
import { z } from 'zod';
import { newestChange } from '../../../lib/components.ts';
import { getDb } from '../../../lib/db.ts';
import { connection } from '../../../lib/github.ts';
import { NO_STORE, turnedAway } from '../../../lib/guard.ts';

export async function GET(request: Request): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const server = z.uuid().safeParse(new URL(request.url).searchParams.get('server'));
  if (!server.success) return new Response(null, { status: 400, headers: NO_STORE });
  const [{ state }, change] = await Promise.all([connection(getDb()), newestChange(getDb(), server.data)]);
  return Response.json({ connected: state === 'ready', change }, { headers: NO_STORE });
}
