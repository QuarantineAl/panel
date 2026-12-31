// What one component declares that can be set, and what its server has now.
import { z } from 'zod';
import { settingsOf } from '../../../lib/components.ts';
import { getDb } from '../../../lib/db.ts';
import { NO_STORE, turnedAway } from '../../../lib/guard.ts';

const asked = z.object({ server: z.uuid(), app: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/) });

export async function GET(request: Request): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const query = asked.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return new Response(null, { status: 400, headers: NO_STORE });
  return Response.json(await settingsOf(getDb(), query.data.server, query.data.app), { headers: NO_STORE });
}
