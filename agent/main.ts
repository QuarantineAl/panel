// The panel-agent container (ROLE=agent), one per server. Node runs this file
// as it is: no build step, no packages.
import { requestHost } from './socket.ts';
import { createTick, every, readPanels } from './tick.ts';

const EVERY_MS = 10_000;
const HOST_TIMEOUT_MS = 15_000;
const socketPath = process.env.PANEL_API_SOCKET ?? '/run/quarantine-panel/api.sock';
const panelsFile = process.env.PANELS_FILE ?? '/config/panels.json';

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => process.exit(0));
}

console.log('panel agent started');
await every(EVERY_MS, createTick({
  readPanels: () => readPanels(panelsFile),
  requestHost: () => requestHost('status', { socketPath, timeoutMs: HOST_TIMEOUT_MS }),
  fetch,
  log: console.log,
}));
