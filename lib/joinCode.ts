// The code that lets a server join. The image also has this file as it is, for
// join-code.ts: only the database may be needed here.
import { createHash, randomInt } from 'node:crypto';
import type { Db } from './db.ts';
import { addEntry } from './history.ts';
import type { Admin } from './identity.ts';

const CODE_MINUTES = 15;

// Codes and tokens are long and random, so a plain hash is enough.
export const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');

// With an environment, only a server of that name can use it, and it ends the
// one before.
export async function createJoinCode(db: Db, actor: Admin, now: Date, { minutes = CODE_MINUTES, environment = null }: { minutes?: number; environment?: string | null } = {}): Promise<string> {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0 O 1 I
  const four = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join('');
  const code = [four(), four(), four(), four()].join('-');
  await db.transaction(async (query) => {
    await query('DELETE FROM join_codes WHERE expires_at < $1 OR (environment = $2 AND used_at IS NULL)', [now, environment]);
    await query('INSERT INTO join_codes (code_hash, created_by, created_by_email, created_at, expires_at, environment) VALUES ($1, $2, $3, $4, $5, $6)', [
      hash(code), actor.id, actor.email, now, new Date(now.getTime() + minutes * 60_000), environment,
    ]);
    await addEntry(query, { at: now, actor, action: 'join_code.create', ...(environment && { detail: { environment } }) });
  });
  return code;
}

// Nobody is signed in yet when a server is set up.
export const setupCode = (db: Db, now: Date) => createJoinCode(db, { id: 'setup', email: 'setup' }, now);
