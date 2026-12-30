// An agent asks what its server should do next. The answer may take 25 s.
import { getDb } from '../../../../lib/db.ts';
import { bearer } from '../../../../lib/http.ts';
import { takeNext } from '../../../../lib/operations.ts';
import { serverOfToken } from '../../../../lib/servers.ts';

export async function GET(request: Request): Promise<Response> {
  const serverId = await serverOfToken(getDb(), bearer(request));
  if (!serverId) return new Response(null, { status: 401 });
  const headers = { 'cache-control': 'no-store' };
  const message = await takeNext(serverId, request.signal);
  return message ? Response.json(message, { headers }) : new Response(null, { status: 204, headers });
}
