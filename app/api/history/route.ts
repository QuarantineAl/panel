// Older entries of the history, or those of one server.
import { z } from 'zod';
import { getDb } from '../../../lib/db.ts';
import { NO_STORE, turnedAway } from '../../../lib/guard.ts';
import { HISTORY_PAGE, listHistory } from '../../../lib/history.ts';
import { historyView } from '../../../lib/view.ts';

const querySchema = z.object({ server: z.uuid().optional(), before: z.string().regex(/^[0-9]{1,18}$/).optional() });

export async function GET(request: Request): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return new Response(null, { status: 400, headers: NO_STORE });
  return Response.json(historyView(await listHistory(getDb(), { ...query.data, limit: HISTORY_PAGE })), { headers: NO_STORE });
}
