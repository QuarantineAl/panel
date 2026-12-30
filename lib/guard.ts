// For the addresses the page asks: only an admin gets past.
import { verifyAdmin } from './identity.ts';

export const NO_STORE = { 'cache-control': 'no-store' };
const STATUS = { 'no-login': 401, 'no-role': 403, unavailable: 503 };

// Null when an admin asks; otherwise the answer to give.
export async function turnedAway(request: Request): Promise<Response | null> {
  const who = await verifyAdmin(request.headers.get('authorization'));
  return typeof who === 'string' ? new Response(null, { status: STATUS[who], headers: NO_STORE }) : null;
}
