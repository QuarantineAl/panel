// The panel's app on GitHub, and what it asks there. The app belongs to the
// organization, is installed on its platform repository only, and may start,
// stop and read workflow runs. It cannot write files.
import { createHash, createPrivateKey, randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import { z } from 'zod';
import type { Db } from './db.ts';
import { addEntry } from './history.ts';
import type { Admin } from './identity.ts';
import { githubSite, orgTitle, panelUrl } from './settings.ts';
import { hasVault, seal, unseal } from './vault.ts';

export const WORKFLOW = 'change.yml';
const API_VERSION = '2026-03-10';
const STATE_MS = 3600_000; // GitHub's own limit for creating an app
const api = () => process.env.GITHUB_API ?? 'https://api.github.com';

// down: ask again later. refused: the app is gone, or may not do this.
export type GitHubProblem = 'github_down' | 'github_refused';
export class GitHubError extends Error {
  code: GitHubProblem;
  status: number;
  constructor(code: GitHubProblem, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function call(token: string, method: string, path: string, body?: object): Promise<Response> {
  let reply: Response;
  try {
    reply = await fetch(`${api()}${path}`, {
      method, cache: 'no-store', signal: AbortSignal.timeout(10_000),
      headers: {
        accept: 'application/vnd.github+json', 'x-github-api-version': API_VERSION, 'user-agent': 'quarantine-panel',
        ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
  } catch (error) {
    throw new GitHubError('github_down', 0, `${method} ${path}: ${(error as Error).name}`);
  }
  if (reply.ok) return reply;
  const limited = reply.status === 429 || (reply.status === 403 && reply.headers.get('x-ratelimit-remaining') === '0');
  throw new GitHubError(reply.status >= 500 || limited ? 'github_down' : 'github_refused', reply.status, `${method} ${path}: ${reply.status}`);
}

type Row = { organization: string; app_id: string; slug: string; private_key: string; installation_id: string | null; repository: string | null };
const readRow = async (db: Db): Promise<Row | undefined> => (await db.query<Row>('SELECT * FROM github'))[0];

function appToken({ app_id, private_key }: Row): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  // A minute back, for clocks that differ. GitHub allows ten minutes.
  return new SignJWT().setProtectedHeader({ alg: 'RS256' }).setIssuer(String(app_id)).setIssuedAt(now - 60).setExpirationTime(now + 480)
    .sign(createPrivateKey(unseal(private_key)));
}

// --- connecting -----------------------------------------------------------------

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
export const organizationName = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/);

// What the browser posts to GitHub, which then asks the person to create it.
export type AppForm = { action: string; manifest: string };
async function appForm(db: Db, admin: Admin, organization: string, serverId: string | null, app: object): Promise<AppForm> {
  const state = randomBytes(24).toString('base64url');
  await db.query('DELETE FROM github_states WHERE expires_at < now()');
  await db.query('INSERT INTO github_states (state_hash, admin, organization, server_id, expires_at) VALUES ($1, $2, $3, $4, $5)', [hash(state), admin.id, organization, serverId, new Date(Date.now() + STATE_MS)]);
  const manifest = { url: panelUrl(), hook_attributes: { url: `${panelUrl()}/healthz`, active: false }, public: false, default_events: [], ...app };
  return { action: `${githubSite()}/organizations/${organization}/settings/apps/new?state=${state}`, manifest: JSON.stringify(manifest) };
}
export const startConnect = (db: Db, admin: Admin, organization: string): Promise<AppForm> => appForm(db, admin, organization, null, {
  name: `Panel of ${orgTitle()}`.slice(0, 34),
  description: 'Lets the web panel start the workflow that changes components. It cannot write to the repository.',
  redirect_url: `${panelUrl()}/github/created`,
  setup_url: `${panelUrl()}/github/installed`,
  default_permissions: { actions: 'write', metadata: 'read' },
});
export const startServerConnect = (db: Db, admin: Admin, organization: string, server: { id: string; environment: string }): Promise<AppForm> => appForm(db, admin, organization, server.id, {
  name: `Server ${server.environment} of ${orgTitle()}`.slice(0, 34),
  description: 'Lets one server read the platform repository and run its workflows. It cannot write to the repository.',
  redirect_url: `${panelUrl()}/github/server/created`,
  setup_url: `${panelUrl()}/github/server/${server.id}/installed`,
  default_permissions: { contents: 'read', metadata: 'read', organization_self_hosted_runners: 'write' },
});
export const installUrl = (slug: string): string => `${githubSite()}/apps/${slug}/installations/new`;

// Why nobody should be sent to install this app, or null. Our apps are private,
// so GitHub shows them to nobody without a token. A server that someone took
// over could name an app of theirs instead, which anyone can install.
const fine = new Set<string>();
export async function appProblem(slug: string): Promise<'foreign_app' | 'github_down' | null> {
  if (fine.has(slug)) return null;
  try {
    await call('', 'GET', `/apps/${slug}`);
    return 'foreign_app';
  } catch (error) {
    if ((error as GitHubError).status !== 404) return 'github_down';
    fine.add(slug);
    return null;
  }
}

// What was asked with this state, once, and only to who asked it.
export async function takeState(db: Db, admin: Admin, state: string, ofServer: boolean): Promise<{ organization: string; server_id: string | null } | undefined> {
  return (await db.query<{ organization: string; server_id: string | null }>(
    `DELETE FROM github_states WHERE state_hash = $1 AND admin = $2 AND expires_at > now() AND (server_id IS NOT NULL) = $3 RETURNING organization, server_id`,
    [hash(state), admin.id, ofServer]))[0];
}
export const isCode = (code: string): boolean => /^[A-Za-z0-9_-]{1,100}$/.test(code);

const created = z.object({ id: z.number().int(), slug: z.string().regex(/^[a-z0-9-]{1,100}$/), pem: z.string().max(10_000), owner: z.object({ login: z.string() }) });

// GitHub sends the person back with a code. The answer is where they install it.
export async function finishConnect(db: Db, admin: Admin, code: string, state: string): Promise<string | null> {
  const asked = await takeState(db, admin, state, false);
  if (!asked || !isCode(code)) return null;
  const app = created.parse(await (await call('', 'POST', `/app-manifests/${code}/conversions`)).json());
  if (app.owner.login.toLowerCase() !== asked.organization.toLowerCase()) return null;
  await db.transaction(async (query) => {
    await query('DELETE FROM github');
    await query('INSERT INTO github (organization, app_id, slug, private_key) VALUES ($1, $2, $3, $4)', [app.owner.login, app.id, app.slug, seal(app.pem)]);
    await addEntry(query, { at: new Date(), actor: admin, action: 'github.create', detail: { app: app.slug } });
  });
  forget();
  return installUrl(app.slug);
}

export type ConnectProblem = GitHubProblem | 'not_created' | 'not_installed' | 'many_repositories' | 'wrong_rights' | 'no_workflow';

// Finds where the app was installed. Can be asked again at any time.
export async function finishInstall(db: Db, admin: Admin): Promise<ConnectProblem | null> {
  const row = await readRow(db);
  if (!row) return 'not_created';
  try {
    const installations = z.array(z.object({ id: z.number().int(), account: z.object({ login: z.string() }), permissions: z.record(z.string(), z.string()), suspended_at: z.string().nullish() }))
      .parse(await (await call(await appToken(row), 'GET', '/app/installations')).json());
    const found = installations.find(({ account, suspended_at }) => account.login.toLowerCase() === row.organization.toLowerCase() && !suspended_at);
    if (!found) return 'not_installed';
    // Someone could give it more on GitHub. Then a stolen key could do more.
    const writes = Object.entries(found.permissions).filter(([, level]) => level !== 'read').map(([name]) => name);
    if (writes.join() !== 'actions') return 'wrong_rights';
    const token = await newToken(row, found.id);
    const { repositories } = z.object({ repositories: z.array(z.object({ full_name: z.string().regex(/^[\w.-]+\/[\w.-]+$/) })) })
      .parse(await (await call(token, 'GET', '/installation/repositories?per_page=2')).json());
    if (repositories.length !== 1) return repositories.length ? 'many_repositories' : 'not_installed';
    const repository = repositories[0].full_name;
    try {
      await call(token, 'GET', `/repos/${repository}/actions/workflows/${WORKFLOW}`);
    } catch (error) {
      if ((error as GitHubError).status === 404) return 'no_workflow';
      throw error;
    }
    await db.query('UPDATE github SET installation_id = $1, repository = $2', [found.id, repository]);
    if (row.repository !== repository) await addEntry(db.query, { at: new Date(), actor: admin, action: 'github.connect', detail: { app: repository } });
    forget();
    return null;
  } catch (error) {
    console.error(`github: ${(error as Error).message}`);
    return error instanceof GitHubError ? error.code : 'github_down';
  }
}

export async function disconnect(db: Db, admin: Admin): Promise<string | null> {
  const [gone] = await db.query<Row>('DELETE FROM github RETURNING *');
  if (gone) await addEntry(db.query, { at: new Date(), actor: admin, action: 'github.disconnect', detail: { app: gone.slug } });
  forget();
  return gone ? `${githubSite()}/organizations/${gone.organization}/settings/apps/${gone.slug}/advanced` : null;
}

export type Connection = { state: 'none' | 'created' | 'ready'; repository: string | null; installUrl: string | null; possible: boolean };
export async function connection(db: Db): Promise<Connection> {
  const row = await readRow(db);
  return {
    state: !row ? 'none' : row.repository && row.installation_id ? 'ready' : 'created',
    repository: row?.repository ?? null,
    installUrl: row ? installUrl(row.slug) : null,
    possible: hasVault(),
  };
}

// --- asking ----------------------------------------------------------------------

// A token lasts an hour. On globalThis: Next loads this file once per route.
const shared = globalThis as { panelGitHub?: { token: string; until: number; repository: string } };
const forget = () => { delete shared.panelGitHub; };

async function newToken(row: Row, installation: number | string): Promise<string> {
  return z.object({ token: z.string() }).parse(await (await call(await appToken(row), 'POST', `/app/installations/${installation}/access_tokens`)).json()).token;
}

async function repo(db: Db, method: string, path: string, body?: object): Promise<Response> {
  for (let again = false; ; again = true) {
    if (!shared.panelGitHub || shared.panelGitHub.until < Date.now()) {
      const row = await readRow(db);
      if (!row?.installation_id || !row.repository) throw new GitHubError('github_refused', 0, 'not connected');
      shared.panelGitHub = { token: await newToken(row, row.installation_id), until: Date.now() + 50 * 60_000, repository: row.repository };
    }
    try {
      return await call(shared.panelGitHub.token, method, `/repos/${shared.panelGitHub.repository}/actions${path}`, body);
    } catch (error) {
      forget(); // it may have been taken back
      if (again || (error as GitHubError).status !== 401) throw error;
    }
  }
}

export async function startWorkflow(db: Db, inputs: Record<string, string>): Promise<number> {
  const reply = await repo(db, 'POST', `/workflows/${WORKFLOW}/dispatches`, { ref: 'main', inputs });
  return z.object({ workflow_run_id: z.number().int() }).parse(await reply.json()).workflow_run_id;
}

// Our run, when its number got lost: change.yml puts the id in the name.
export async function findRun(db: Db, id: string): Promise<number | null> {
  const { workflow_runs: runs } = z.object({ workflow_runs: z.array(z.object({ id: z.number().int(), display_title: z.string() })) })
    .parse(await (await repo(db, 'GET', `/workflows/${WORKFLOW}/runs?per_page=30`)).json());
  return runs.find(({ display_title }) => display_title.includes(id))?.id ?? null;
}

const run = z.object({ run_attempt: z.number().int(), status: z.string(), conclusion: z.string().nullable(), html_url: z.url({ protocol: /^https?$/ }) });
const job = z.object({ id: z.number().int(), name: z.string(), status: z.string(), conclusion: z.string().nullable(), runner_id: z.number().nullish(), started_at: z.string().nullish(), completed_at: z.string().nullish() });
export type Run = z.infer<typeof run>;
export type Job = z.infer<typeof job>;

export async function readRun(db: Db, id: string): Promise<{ run: Run; jobs: Job[] }> {
  const [one, all] = await Promise.all([repo(db, 'GET', `/runs/${id}`), repo(db, 'GET', `/runs/${id}/jobs?per_page=50`)]);
  return { run: run.parse(await one.json()), jobs: z.object({ jobs: z.array(job) }).parse(await all.json()).jobs };
}
export const cancelRun = (db: Db, id: string) => repo(db, 'POST', `/runs/${id}/cancel`);
export const repeatRun = (db: Db, id: string) => repo(db, 'POST', `/runs/${id}/rerun-failed-jobs`);

const LOG_BYTES = 2_000_000;
// The end of a job's log, without times and colors.
export async function readLog(db: Db, jobId: number): Promise<string[]> {
  const text = Buffer.from(await (await repo(db, 'GET', `/jobs/${jobId}/logs`)).arrayBuffer()).subarray(-LOG_BYTES).toString('utf8');
  return text.split('\n')
    .map((line) => line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\u001B\[[\d;]*m/g, '').replace(/\p{Cc}+/gu, ' ').trimEnd().slice(0, 500).toWellFormed())
    .filter((line) => line !== '');
}
