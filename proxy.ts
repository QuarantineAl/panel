// Security headers for every page. Who may see a page is checked in the page
// itself (lib/identity.ts), not here.
import { NextResponse, type NextRequest } from 'next/server';
import { githubSite, orgLogoUrl } from './lib/settings.ts';

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const logo = orgLogoUrl();
  const dev = process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : '';
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data:${logo ? ` ${new URL(logo).origin}` : ''}`,
    "object-src 'none'", "base-uri 'none'", `form-action 'self' ${new URL(githubSite()).origin}` /* to connect it */, "frame-ancestors 'none'",
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', policy); // Next puts the nonce on its scripts
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  response.headers.set('cache-control', 'no-store');
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'same-origin');
  return response;
}

export const config = { matcher: ['/((?!_next/static|agent/|healthz).*)'] };
