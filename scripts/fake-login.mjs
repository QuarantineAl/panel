// Pretends to be Zitadel, for tests and local work: publishes a key and makes
// login tokens that it signed.
import { createServer } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

export const CLIENT_ID = 'panel-client';
export const PROJECT_ID = '1234';
export const ACCESS_TOKEN = 'access-1';
export const ROLES = `urn:zitadel:iam:org:project:${PROJECT_ID}:roles`;

export async function startFakeLogin(port = 0) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const keys = JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }] });
  // What Zitadel says about the person right now; change it as a test needs.
  const person = { status: 200, headers: {}, body: { sub: 'user-1', [ROLES]: { 'panel:admin': { 1: 'example.test' } } } };
  const server = createServer((request, response) => {
    if (request.url === '/oidc/v1/userinfo') {
      if (person.status === 0) return; // no answer
      const known = request.headers.authorization === `Bearer ${ACCESS_TOKEN}`;
      response.writeHead(known ? person.status : 401, { 'content-type': 'application/json', ...person.headers })
        .end(typeof person.body === 'string' ? person.body : JSON.stringify(person.body));
      return;
    }
    response.writeHead(request.url === '/oauth/v2/keys' ? 200 : 404, { 'content-type': 'application/json' }).end(keys);
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const issuer = `http://127.0.0.1:${server.address().port}`;
  // `claims` replaces any of the usual ones; undefined leaves one out.
  const token = (claims = {}, key = privateKey, alg = 'RS256') => new SignJWT({
    iss: issuer, aud: [CLIENT_ID, PROJECT_ID], azp: CLIENT_ID, sub: 'user-1', email: 'alice@example.test', email_verified: true,
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600,
    [ROLES]: { 'panel:admin': { 1: 'example.test' } },
    ...claims,
  }).setProtectedHeader({ alg, kid: 'k1' }).sign(key);
  return { issuer, token, person, close: () => { server.closeAllConnections(); server.close(); } };
}
