// The machine users of one server, and what one can be given.
import { z } from 'zod';
import { getDb } from '../../../lib/db.ts';
import { NO_STORE, turnedAway } from '../../../lib/guard.ts';
import { readMachines } from '../../../lib/machines.ts';

export async function GET(request: Request): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const server = z.uuid().safeParse(new URL(request.url).searchParams.get('server'));
  if (!server.success) return new Response(null, { status: 400, headers: NO_STORE });
  return Response.json(await readMachines(getDb(), server.data), { headers: NO_STORE });
}
