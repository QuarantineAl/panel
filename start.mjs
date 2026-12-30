// One image, two containers: ROLE says which one this is.
const { ROLE } = process.env;

if (ROLE === 'panel') await import('./server.js');
else if (ROLE === 'agent') await import('./agent/main.ts');
else {
  console.error(`ROLE must be "panel" or "agent", not "${ROLE ?? ''}"`);
  process.exit(1);
}
