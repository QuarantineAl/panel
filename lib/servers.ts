// The joined servers and what they last reported.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { Db } from './db.ts';
import { addEntry } from './history.ts';
import type { Admin } from './identity.ts';
import { isUnavailable, reportSchema, type Report } from './report.ts';
import { componentState, runnerLastUp, type LastUp } from './state.ts';

const CODE_MINUTES = 15;
const SILENT_MS = 30_000; // longer than this without a call: not reachable
const GAP_MS = 60_000; // longer than this between reports: changes were missed

export type Problem = 'unreadable' | 'unavailable';
export type ServerView = {
  id: string;
  environment: string;
  domain: string;
  joinedAt: Date;
  lastSeenAt: Date | null;
  reachable: boolean;
  problem: Problem | null;
  report: Report | null; // the last good one, from reportedAt
  reportedAt: Date | null;
  since: Record<string, Date | null>;
  runnerLastUp: LastUp;
};

// Codes and tokens are long and random, so a plain hash is enough.
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');

export async function createJoinCode(db: Db, actor: Admin, now: Date): Promise<string> {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0 O 1 I
  const four = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join('');
  const code = [four(), four(), four(), four()].join('-');
  await db.transaction(async (query) => {
    await query('DELETE FROM join_codes WHERE expires_at < $1', [now]);
    await query('INSERT INTO join_codes (code_hash, created_by, created_by_email, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)', [
      hash(code), actor.id, actor.email, now, new Date(now.getTime() + CODE_MINUTES * 60_000),
    ]);
    await addEntry(query, { at: now, actor, action: 'join_code.create' });
  });
  return code;
}

// Null when the code is wrong, used or too old.
export async function joinServer(
  db: Db, { code, environment, domain }: { code: string; environment: string; domain: string }, now: Date,
): Promise<{ id: string; token: string } | null> {
  return db.transaction(async (query) => {
    const [used] = await query<Admin>(
      'UPDATE join_codes SET used_at = $2 WHERE code_hash = $1 AND used_at IS NULL AND expires_at > $2 RETURNING created_by AS id, created_by_email AS email', [hash(code), now]);
    if (!used) return null;
    const token = randomBytes(32).toString('base64url');
    // Joining again keeps the server and ends its old token.
    const [{ id }] = await query<{ id: string }>(
      `INSERT INTO servers (environment, domain, token_hash, joined_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (environment, domain) DO UPDATE SET token_hash = excluded.token_hash, joined_at = excluded.joined_at, revoked_at = NULL
       RETURNING id`, [environment, domain, hash(token), now]);
    await addEntry(query, { at: now, actor: used, action: 'server.join', serverId: id, detail: { environment, domain } });
    return { id, token };
  });
}

export async function revokeServer(db: Db, id: string, actor: Admin, now: Date): Promise<void> {
  await db.transaction(async (query) => {
    const [gone] = await query('UPDATE servers SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL RETURNING environment, domain', [id, now]);
    if (gone) await addEntry(query, { at: now, actor, action: 'server.remove', serverId: id, detail: gone });
  });
}

// Whose token it is, or null. Asked before anything else of a request is
// read, so that nobody else can send big ones.
export const serverOfToken = async (db: Db, token: string): Promise<string | null> =>
  (await db.query<{ id: string }>('SELECT id FROM servers WHERE token_hash = $1 AND revoked_at IS NULL', [hash(token)]))[0]?.id ?? null;

export async function recordReport(db: Db, token: string, body: unknown, now: Date): Promise<'ok' | 'unauthorized' | 'unreadable'> {
  return db.transaction(async (query) => {
    const [server] = await query<{ id: string; reported_at: Date | null; runner_last_up: LastUp }>(
      'SELECT id, reported_at, runner_last_up FROM servers WHERE token_hash = $1 AND revoked_at IS NULL FOR UPDATE', [hash(token)]);
    if (!server) return 'unauthorized';

    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      const problem: Problem = isUnavailable(body) ? 'unavailable' : 'unreadable';
      // The last good report stays, to show greyed.
      await query('UPDATE servers SET last_seen_at = $2, problem = $3 WHERE id = $1', [server.id, now, problem]);
      return problem === 'unavailable' ? 'ok' : 'unreadable';
    }

    const report = parsed.data;
    const watched = server.reported_at !== null && now.getTime() - server.reported_at.getTime() <= GAP_MS;
    const lastUp = runnerLastUp(report, watched ? server.runner_last_up : {}, now);
    await query('UPDATE servers SET last_seen_at = $2, reported_at = $2, last_report = $3, runner_last_up = $4, problem = NULL WHERE id = $1', [
      server.id, now, JSON.stringify(report), JSON.stringify(lastUp),
    ]);
    const states = Object.fromEntries(report.components.map((c) => [c.name, componentState(c, now, lastUp)]));
    await query('DELETE FROM component_states WHERE server_id = $1 AND NOT ($2::jsonb ? component)', [server.id, JSON.stringify(states)]);
    // since: the moment we saw it change; null when we could have missed one.
    await query(
      `INSERT INTO component_states AS old (server_id, component, state) SELECT $1, key, value FROM jsonb_each_text($2::jsonb)
       ON CONFLICT (server_id, component) DO UPDATE SET state = excluded.state,
         since = CASE WHEN NOT $3::boolean THEN NULL WHEN old.state = excluded.state THEN old.since ELSE $4::timestamptz END
       WHERE old.state <> excluded.state OR (NOT $3::boolean AND old.since IS NOT NULL)`,
      [server.id, JSON.stringify(states), watched, now]);
    return 'ok';
  });
}

export async function listServers(db: Db, now: Date): Promise<ServerView[]> {
  const rows = await db.query(
    `SELECT s.*, (SELECT jsonb_object_agg(component, since) FROM component_states WHERE server_id = s.id) AS since
     FROM servers s WHERE revoked_at IS NULL ORDER BY environment <> 'prod', environment, domain`);
  return rows.map((row) => ({
    id: row.id,
    environment: row.environment,
    domain: row.domain,
    joinedAt: row.joined_at,
    lastSeenAt: row.last_seen_at,
    reachable: row.last_seen_at !== null && now.getTime() - row.last_seen_at.getTime() <= SILENT_MS,
    problem: row.problem,
    // Checked again: an older version of the panel may have stored it.
    report: reportSchema.safeParse(row.last_report).data ?? null,
    reportedAt: row.reported_at,
    runnerLastUp: row.runner_last_up,
    since: Object.fromEntries(Object.entries(row.since ?? {}).map(([name, at]) => [name, at ? new Date(at as string) : null])),
  }));
}
