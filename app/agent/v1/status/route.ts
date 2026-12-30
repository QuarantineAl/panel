// An agent reports its server's status, every 10 seconds.
import { getDb } from '../../../../lib/db.ts';
import { readJson } from '../../../../lib/http.ts';
import { isServerToken, recordReport } from '../../../../lib/servers.ts';

const MAX_BYTES = 256 * 1024;
const STATUS = { ok: 204, unauthorized: 401, unreadable: 422 };

export async function POST(request: Request): Promise<Response> {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S{1,300})$/)?.[1];
  if (!token || !(await isServerToken(getDb(), token))) return new Response(null, { status: 401 });
  const body = await readJson(request, MAX_BYTES);
  if (body === 'too-big') return new Response(null, { status: 413 });
  return new Response(null, { status: STATUS[await recordReport(getDb(), token, body, new Date())] });
}
