// Who changed what, on which server, and how it ended. Kept for 12 months.
import type { Admin } from './identity.ts';
import type { Db, Query } from './db.ts';

export const HISTORY_PAGE = 50;

export type Entry = {
  id: string; at: Date; actor: string | null; action: string; server: string | null; target: string | null;
  detail: Record<string, unknown>; result: string | null;
};
type NewEntry = { at: Date; actor: Admin; action: string; serverId?: string | null; detail?: object; target?: string | null; operationId?: string; result?: string };

export const addEntry = (query: Query, { at, actor, action, serverId = null, detail = {}, target = null, operationId, result }: NewEntry) =>
  query(
    `INSERT INTO audit_log (at, actor, actor_email, action, server_id, detail, target, operation_id, result, finished_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $9::text IS NULL THEN NULL ELSE $1::timestamptz END)`,
    [at, actor.id, actor.email, action, serverId, JSON.stringify(detail), target, operationId ?? null, result ?? null]);

// The newest first; `before` is the last id of the page above.
export async function listHistory(db: Db, { server, before, limit }: { server?: string; before?: string; limit: number }): Promise<Entry[]> {
  return db.query<Entry>(
    `SELECT a.id::text, a.at, a.actor_email AS actor, a.action, s.environment AS server, a.target, a.detail,
       CASE WHEN a.operation_id IS NULL AND a.result IS NULL THEN 'done' ELSE a.result END AS result
     FROM audit_log a LEFT JOIN servers s ON s.id = a.server_id
     WHERE ($1::uuid IS NULL OR a.server_id = $1) AND ($2::bigint IS NULL OR a.id < $2) ORDER BY a.id DESC LIMIT $3`,
    [server ?? null, before ?? null, limit]);
}

// A change the last run of the panel was waiting for: nobody waits any more.
// Its server may still answer, and then the entry says so. Changes of
// components go on without the panel, on GitHub.
export const closeOpenEntries = (db: Db) =>
  db.query("UPDATE audit_log SET result = 'unconfirmed' WHERE operation_id IS NOT NULL AND result IS NULL AND action NOT LIKE 'component.%'", []);

export const forgetOldEntries = (db: Db, now: Date) => db.query("DELETE FROM audit_log WHERE at < $1::timestamptz - interval '12 months'", [now]);
