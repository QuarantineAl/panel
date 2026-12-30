// Pretends to be a server's `quarantine panel api`:
//   node scripts/fake-host.mjs <socket> [ok|broken|silent]
// ok answers with fixtures/status.json, broken with an error (as when Docker
// is down), silent never answers.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { pathToFileURL } from 'node:url';
import { answerPeople, demoPeople, OPERATIONS } from './fake-people.mjs';

export const status = JSON.parse(readFileSync(new URL('./fixtures/status.json', import.meta.url), 'utf8'));

// Change `report` or `world` while it runs, and the next answer has it.
export function startFakeHost(socketPath, mode = 'ok', report = status, world = demoPeople()) {
  const server = createServer((socket) => {
    let request = '';
    socket.on('error', () => {}); // the agent may hang up first
    socket.setEncoding('utf8').on('data', async (chunk) => {
      request += chunk;
      if (!request.includes('\n') || mode === 'silent') return;
      const asked = JSON.parse(request);
      const reply =
        mode === 'broken' ? { ok: false, code: 'internal', error: 'could not read the status' }
        : asked.op === 'status' ? { ok: true, status: report }
        : OPERATIONS.includes(asked.op) ? await answerPeople(world, report.access, asked)
        : { ok: false, code: 'unknown_op', error: 'this server does not know that operation' };
      socket.end(`${JSON.stringify(reply)}\n`);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => resolve(server));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [socketPath, mode] = process.argv.slice(2);
  await startFakeHost(socketPath, mode);
  console.log(`fake host on ${socketPath}`);
}
