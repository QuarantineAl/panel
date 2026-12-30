// The panel-agent container (ROLE=agent), one per server. Node runs this file
// as it is: no build step, no packages.
import { requestHost } from './socket.ts';
import { createTick, every, readPanels, readStatus } from './tick.ts';
import { createWork } from './work.ts';

const EVERY_MS = 10_000;
const STATUS_TIMEOUT_MS = 15_000;
const WORK_TIMEOUT_MS = 95_000; // the server itself stops after 90 s
const socketPath = process.env.PANEL_API_SOCKET ?? '/run/quarantine-panel/api.sock';
const panelsFile = process.env.PANELS_FILE ?? '/config/panels.json';

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => process.exit(0));
}

console.log('panel agent started');
const shared = { readPanels: () => readPanels(panelsFile), fetch, log: console.log };
void createWork({ ...shared, requestHost: (request) => requestHost(request, { socketPath, timeoutMs: WORK_TIMEOUT_MS }) })(new AbortController().signal);
await every(EVERY_MS, createTick({
  ...shared, requestHost: async () => readStatus(await requestHost({ op: 'status' }, { socketPath, timeoutMs: STATUS_TIMEOUT_MS })),
}));
