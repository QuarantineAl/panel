// GitHub sends the person here after creating a server's app, and from here
// on to installing it.
import { getDb } from '../../../../lib/db.ts';
import { NO_STORE } from '../../../../lib/guard.ts';
import { confirmAdmin } from '../../../../lib/identity.ts';
import { finishServerApp } from '../../../../lib/setup.ts';
import { panelUrl } from '../../../../lib/settings.ts';

export async function GET(request: Request): Promise<Response> {
  const admin = await confirmAdmin(request.headers.get('authorization'), request.headers.get('x-forwarded-access-token'));
  const query = new URL(request.url).searchParams;
  const location = typeof admin === 'string' ? `${panelUrl()}/` : await finishServerApp(getDb(), admin, query.get('code') ?? '', query.get('state') ?? '');
  return new Response(null, { status: 303, headers: { ...NO_STORE, location } });
}
