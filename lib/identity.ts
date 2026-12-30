// Who is asking. The login proxy in front passes on the person's ID token;
// it is checked here on every request, because other containers can reach the
// panel without the proxy.
import { createLocalJWKSet, createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';

const ADMIN_ROLE = 'panel:admin';

export type Admin = { id: string; email: string | null };

const setting = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const OLD_KEYS_MS = 12 * 3600_000; // as long as a login lasts
const RETRY_MS = 30_000;

// Zitadel's public keys, fetched again every 10 minutes and when a new one
// appears. While Zitadel is down the last ones still count: that is when the
// panel is needed most. The address is ours, never one from a token.
export function zitadelKeys(issuer: string, now = Date.now, cacheMaxAge = 600_000): JWTVerifyGetKey {
  const remote = createRemoteJWKSet(new URL(`${issuer}/oauth/v2/keys`), { timeoutDuration: 5_000, cacheMaxAge });
  let good = -Infinity;
  let failed = -Infinity;
  return async (header, token) => {
    const old = () => {
      const jwks = remote.jwks();
      return jwks && now() - good <= OLD_KEYS_MS ? createLocalJWKSet(jwks)(header, token) : null;
    };
    if (now() - failed <= RETRY_MS) {
      const key = await old();
      if (key) return key;
    }
    try {
      const key = await remote(header, token);
      good = now();
      return key;
    } catch (error) {
      if (isTokenProblem(error)) throw error;
      // Anything else means nobody new can get in: say why in the log.
      console.error(`login: could not get Zitadel's keys: ${(error as Error).message}`);
      failed = now();
      const key = await old();
      if (key) return key;
      throw error;
    }
  };
}

let keys: { issuer: string; get: JWTVerifyGetKey } | undefined;
function keysOf(issuer: string) {
  if (keys?.issuer !== issuer) keys = { issuer, get: zitadelKeys(issuer) };
  return keys.get;
}

export type Refusal = 'no-login' | 'no-role' | 'unavailable'; // unavailable: Zitadel's keys can't be had

export async function verifyAdmin(authorization: string | null): Promise<Admin | Refusal> {
  const issuer = setting('OIDC_ISSUER');
  const clientId = setting('OIDC_CLIENT_ID');
  const token = authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return 'no-login';
  let claims: JWTPayload;
  try {
    ({ payload: claims } = await jwtVerify(token, keysOf(issuer), {
      algorithms: ['RS256'], issuer, audience: clientId, requiredClaims: ['sub', 'exp', 'iat'], clockTolerance: '30s',
    }));
  } catch (error) {
    return isTokenProblem(error) ? 'no-login' : 'unavailable';
  }
  // The audience lists every client of the project; azp is the one that
  // asked for the token.
  if (!claims.sub || (claims.azp ?? claims.client_id) !== clientId) return 'no-login';
  if (!hasRole(claims, setting('OIDC_PROJECT_ID'))) return 'no-role';
  return { id: claims.sub, email: claims.email_verified === true && typeof claims.email === 'string' ? claims.email : null };
}

const hasRole = (claims: JWTPayload, projectId: string) =>
  [`urn:zitadel:iam:org:project:${projectId}:roles`, 'urn:zitadel:iam:org:project:roles'].some((claim) => {
    const roles = claims[claim];
    return typeof roles === 'object' && roles !== null && Object.hasOwn(roles, ADMIN_ROLE);
  });

// Asked before each change. The login's own token can be hours old; Zitadel
// knows whether the person still has the role now.
export async function confirmAdmin(authorization: string | null, accessToken: string | null): Promise<Admin | Refusal> {
  const who = await verifyAdmin(authorization);
  if (typeof who === 'string') return who;
  if (!accessToken || !/^[\w.~+/=-]+$/.test(accessToken)) return 'no-login';
  try {
    const reply = await fetch(`${setting('OIDC_ISSUER')}/oidc/v1/userinfo`, {
      headers: { authorization: `Bearer ${accessToken}` }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5_000),
    });
    if (reply.status === 401 || reply.status === 403) return 'no-login';
    if (!reply.ok) throw new Error(`answered ${reply.status}`);
    const claims = await reply.json() as JWTPayload | null;
    if (typeof claims !== 'object' || claims === null) throw new Error('unreadable answer');
    if (claims.sub !== who.id) return 'no-login';
    return hasRole(claims, setting('OIDC_PROJECT_ID')) ? who : 'no-role';
  } catch (error) {
    const { name, cause } = error as Error;
    console.error(`login: Zitadel did not say whether the role is still there (${(cause as NodeJS.ErrnoException | undefined)?.code ?? name})`);
    return 'unavailable';
  }
}

// jose uses its general error when the keys' answer is bad.
const isTokenProblem = (error: unknown) =>
  error instanceof errors.JOSEError && error.code !== errors.JOSEError.code
  && !(error instanceof errors.JWKSTimeout) && !(error instanceof errors.JWKSInvalid);
