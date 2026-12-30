// The state of every server. The page asks every 5 seconds.
import { getDb } from '../../../lib/db.ts';
import { verifyAdmin } from '../../../lib/identity.ts';
import { listServers } from '../../../lib/servers.ts';
import { stateView } from '../../../lib/view.ts';

export async function GET(request: Request): Promise<Response> {
  const headers = { 'cache-control': 'no-store' };
  const who = await verifyAdmin(request.headers.get('authorization'));
  if (who === 'no-login') return new Response(null, { status: 401, headers });
  if (who === 'no-role') return new Response(null, { status: 403, headers });
  if (who === 'unavailable') return new Response(null, { status: 503, headers });
  const now = new Date();
  return Response.json(stateView(await listServers(getDb(), now), now), { headers });
}
