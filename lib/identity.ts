// Who is asking. The login proxy in front passes on the person's ID token;
// it is checked here on every request, because other containers can reach the
// panel without the proxy.
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from 'jose';

const ADMIN_ROLE = 'panel:admin';

export type Admin = { id: string; email: string | null };

const setting = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

// Zitadel's public keys, kept for a while and fetched again when a new one
// appears. The address is ours, never one from a token.
let keys: { issuer: string; get: ReturnType<typeof createRemoteJWKSet> } | undefined;
function keysOf(issuer: string) {
  if (keys?.issuer !== issuer) keys = { issuer, get: createRemoteJWKSet(new URL(`${issuer}/oauth/v2/keys`), { timeoutDuration: 5_000 }) };
  return keys.get;
}

export async function verifyAdmin(authorization: string | null): Promise<Admin | 'no-login' | 'no-role'> {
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
    // Anything but a bad token means nobody can get in: say why in the log.
    if (!isTokenProblem(error)) console.error(`login: could not use Zitadel's keys: ${(error as Error).message}`);
    return 'no-login';
  }
  // The audience lists every client of the project; azp is the one that
  // asked for the token.
  if (!claims.sub || (claims.azp !== undefined && claims.azp !== clientId)) return 'no-login';
  if (!hasRole(claims, setting('OIDC_PROJECT_ID'))) return 'no-role';
  return { id: claims.sub, email: claims.email_verified === true && typeof claims.email === 'string' ? claims.email : null };
}

const hasRole = (claims: JWTPayload, projectId: string) =>
  [`urn:zitadel:iam:org:project:${projectId}:roles`, 'urn:zitadel:iam:org:project:roles'].some((claim) => {
    const roles = claims[claim];
    return typeof roles === 'object' && roles !== null && Object.hasOwn(roles, ADMIN_ROLE);
  });

// jose uses its general error when the keys' answer is bad.
const isTokenProblem = (error: unknown) =>
  error instanceof errors.JOSEError && error.code !== errors.JOSEError.code
  && !(error instanceof errors.JWKSTimeout) && !(error instanceof errors.JWKSInvalid);
