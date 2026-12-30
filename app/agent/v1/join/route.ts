// `quarantine panel join` trades a one-time code for this server's token.
import { z } from 'zod';
import { getDb } from '../../../../lib/db.ts';
import { readJson } from '../../../../lib/http.ts';
import { joinServer } from '../../../../lib/servers.ts';

const bodySchema = z.object({
  code: z.string().max(100),
  environment: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  domain: z.string().max(253).regex(z.regexes.domain),
});

export async function POST(request: Request): Promise<Response> {
  const body = bodySchema.safeParse(await readJson(request, 4096));
  if (!body.success) return Response.json({ error: 'bad request' }, { status: 400 });
  const joined = await joinServer(getDb(), body.data, new Date());
  if (!joined) return Response.json({ error: 'the code is wrong, used or expired' }, { status: 403 });
  return Response.json(joined, { headers: { 'cache-control': 'no-store' } });
}
