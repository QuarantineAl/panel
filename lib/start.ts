import { getDb, migrate } from './db.ts';
import { closeOpenEntries, forgetOldEntries } from './history.ts';

const DAY_MS = 24 * 3600_000;

export async function prepareDatabase() {
  try {
    await migrate(getDb());
    await closeOpenEntries(getDb());
    await forgetOldEntries(getDb(), new Date());
  } catch (error) {
    // Docker starts the container again; the database may be there by then.
    console.error(`could not prepare the database: ${(error as Error).message}`);
    process.exit(1);
  }
  setInterval(() => forgetOldEntries(getDb(), new Date()).catch((error: Error) => console.error(`history: ${error.message}`)), DAY_MS).unref();
}
