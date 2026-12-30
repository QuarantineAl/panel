// How a change is going. The page asks every second until it ended.
import { z } from 'zod';
import { getDb } from '../../../../lib/db.ts';
import { NO_STORE, turnedAway } from '../../../../lib/guard.ts';
import { changeState } from '../../../../lib/operations.ts';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const away = await turnedAway(request);
  if (away) return away;
  const id = z.uuid().safeParse((await params).id);
  const state = id.success ? await changeState(getDb(), id.data) : null;
  return state ? Response.json(state, { headers: NO_STORE }) : new Response(null, { status: 404, headers: NO_STORE });
}
