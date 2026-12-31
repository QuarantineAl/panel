// Prints one join code. `quarantine setup` runs it on a new server:
//   docker exec quarantine-panel node join-code.ts
import { connect } from './lib/db.ts';
import { setupCode } from './lib/joinCode.ts';

console.log(await setupCode(connect(), new Date()));
process.exit(); // the database's connections would keep it open
