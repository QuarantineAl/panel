// GitHub sends the person here after creating the panel's app, and from here
// on to installing it.
import { getDb } from '../../../lib/db.ts';
import { finishConnect } from '../../../lib/github.ts';
import { NO_STORE } from '../../../lib/guard.ts';
import { confirmAdmin } from '../../../lib/identity.ts';
import { panelUrl } from '../../../lib/settings.ts';

const to = (location: string) => new Response(null, { status: 303, headers: { ...NO_STORE, location } });

export async function GET(request: Request): Promise<Response> {
  const admin = await confirmAdmin(request.headers.get('authorization'), request.headers.get('x-forwarded-access-token'));
  if (typeof admin === 'string') return to(`${panelUrl()}/servers`);
  const query = new URL(request.url).searchParams;
  try {
    const next = await finishConnect(getDb(), admin, query.get('code') ?? '', query.get('state') ?? '');
    return to(next ?? `${panelUrl()}/servers?github=not_created`);
  } catch (error) {
    console.error(`github: ${(error as Error).message}`);
    return to(`${panelUrl()}/servers?github=github_down`);
  }
}
