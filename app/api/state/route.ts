// The state of every server. The page asks every 5 seconds.
import { getDb } from '../../../lib/db.ts';
import { NO_STORE, turnedAway } from '../../../lib/guard.ts';
import { listServers } from '../../../lib/servers.ts';
import { stateView } from '../../../lib/view.ts';

export async function GET(request: Request): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const now = new Date();
  return Response.json(stateView(await listServers(getDb(), now), now), { headers: NO_STORE });
}
