// GitHub sends the person here after installing a server's app. The server
// looks where it was installed, and the page shows how that goes.
import { getDb } from '../../../../../lib/db.ts';
import { NO_STORE } from '../../../../../lib/guard.ts';
import { requestChange } from '../../../../../lib/people.ts';
import { listServers } from '../../../../../lib/servers.ts';
import { panelUrl } from '../../../../../lib/settings.ts';

export async function GET(request: Request, { params }: { params: Promise<{ server: string }> }): Promise<Response> {
  const { server: id } = await params;
  const asking = { authorization: request.headers.get('authorization'), accessToken: request.headers.get('x-forwarded-access-token') };
  const asked = await requestChange(getDb(), asking, id, 'github.connect', {}, undefined);
  const server = 'id' in asked && (await listServers(getDb(), new Date())).find((one) => one.id === id);
  return new Response(null, { status: 303, headers: { ...NO_STORE, location: `${panelUrl()}/${server ? `?server=${encodeURIComponent(server.environment)}` : ''}` } });
}
