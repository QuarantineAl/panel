// Runs once when the panel starts, before it answers anything.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await (await import('./lib/start.ts')).prepareDatabase();
}
