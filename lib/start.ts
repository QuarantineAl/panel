import { getDb, migrate } from './db.ts';

export async function prepareDatabase() {
  try {
    await migrate(getDb());
  } catch (error) {
    // Docker starts the container again; the database may be there by then.
    console.error(`could not prepare the database: ${(error as Error).message}`);
    process.exit(1);
  }
}
