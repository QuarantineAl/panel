// GitHub sends the person here after installing the panel's app.
import { getDb } from '../../../lib/db.ts';
import { finishInstall } from '../../../lib/github.ts';
import { NO_STORE } from '../../../lib/guard.ts';
import { confirmAdmin } from '../../../lib/identity.ts';
import { panelUrl } from '../../../lib/settings.ts';

export async function GET(request: Request): Promise<Response> {
  const admin = await confirmAdmin(request.headers.get('authorization'), request.headers.get('x-forwarded-access-token'));
  const problem = typeof admin === 'string' ? null : await finishInstall(getDb(), admin);
  return new Response(null, { status: 303, headers: { ...NO_STORE, location: `${panelUrl()}/servers${problem ? `?github=${problem}` : ''}` } });
}
