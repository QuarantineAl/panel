import { PGlite } from '@electric-sql/pglite';
import { migrate, type Db, type Query } from '../../lib/db.ts';

// A real Postgres in memory, one for each test.
export async function testDb(): Promise<Db> {
  const lite = new PGlite();
  // Like pg: without parameters, one text may hold several statements.
  const wrap = (q: Pick<PGlite, 'query' | 'exec'>): Query => async (text, params) =>
    (params ? await q.query(text, params) : (await q.exec(text)).at(-1)!).rows as never;
  const db: Db = { query: wrap(lite), transaction: (work) => lite.transaction((tx) => work(wrap(tx as never))) as never };
  await migrate(db);
  return db;
}
