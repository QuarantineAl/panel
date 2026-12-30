import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool, type QueryResultRow } from 'pg';

export type Query = <Row extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) => Promise<Row[]>;
export type Db = { query: Query; transaction<T>(work: (query: Query) => Promise<T>): Promise<T> };

let db: Db | undefined;
export const getDb = (): Db => (db ??= connect());

export function connect(): Db {
  const env = (name: string) => {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  const pool = new Pool({
    host: env('DATABASE_HOST'),
    port: Number(process.env.DATABASE_PORT ?? 5432),
    database: env('DATABASE_NAME'),
    user: env('DATABASE_USER'),
    password: env('DATABASE_PASSWORD'),
    max: 5,
    connectionTimeoutMillis: 5_000,
    query_timeout: 10_000,
  });
  // Without this, Postgres restarting would end the whole process.
  pool.on('error', (error) => console.error(`database: ${error.message}`));
  return {
    query: async (text, params) => (await pool.query(text, params)).rows as never,
    async transaction(work) {
      const client = await pool.connect();
      let broken: Error | undefined;
      try {
        await client.query('BEGIN');
        const result = await work(async (text, params) => (await client.query(text, params)).rows as never);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch((e: Error) => { broken = e; });
        throw error;
      } finally {
        client.release(broken);
      }
    },
  };
}

// Runs the new files of migrations/, in order. The lock makes a second
// container starting at the same time wait.
export async function migrate(db: Db, folder = join(/* turbopackIgnore: true */ process.cwd(), 'migrations')): Promise<void> {
  const files = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort();
  await db.transaction(async (query) => {
    await query('SELECT pg_advisory_xact_lock(64710)');
    await query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await query('SELECT name FROM migrations')).map(({ name }) => name));
    for (const name of files.filter((file) => !done.has(file))) {
      await query(await readFile(join(folder, name), 'utf8'));
      await query('INSERT INTO migrations (name) VALUES ($1)', [name]);
    }
  });
}
