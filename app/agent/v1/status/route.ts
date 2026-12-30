// An agent reports its server's status, every 10 seconds.
import { getDb } from '../../../../lib/db.ts';
import { bearer, readJson } from '../../../../lib/http.ts';
import { recordReport, serverOfToken } from '../../../../lib/servers.ts';

const MAX_BYTES = 256 * 1024;
const STATUS = { ok: 204, unauthorized: 401, unreadable: 422 };

export async function POST(request: Request): Promise<Response> {
  const token = bearer(request);
  if (!(await serverOfToken(getDb(), token))) return new Response(null, { status: 401 });
  const body = await readJson(request, MAX_BYTES);
  if (body === 'too-big') return new Response(null, { status: 413 });
  return new Response(null, { status: STATUS[await recordReport(getDb(), token, body, new Date())] });
}
