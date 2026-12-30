// Pretends to be a server's `quarantine panel api`:
//   node scripts/fake-host.mjs <socket> [ok|broken|silent]
// ok answers with fixtures/status.json, broken with an error (as when Docker
// is down), silent never answers.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { pathToFileURL } from 'node:url';

export const status = JSON.parse(readFileSync(new URL('./fixtures/status.json', import.meta.url), 'utf8'));

// Change `report` while it runs, and the next answer has it.
export function startFakeHost(socketPath, mode = 'ok', report = status) {
  const server = createServer((socket) => {
    let request = '';
    socket.on('error', () => {}); // the agent may hang up first
    socket.setEncoding('utf8').on('data', (chunk) => {
      request += chunk;
      if (!request.includes('\n') || mode === 'silent') return;
      const known = JSON.parse(request).op === 'status';
      const reply =
        mode === 'broken' ? { ok: false, code: 'internal', error: 'could not read the status' }
        : known ? { ok: true, status: report }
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
