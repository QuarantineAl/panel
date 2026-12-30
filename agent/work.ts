// Carries requests: asks each joined panel what to do next, hands it to the
// server, and brings the reply back. It doesn't look into either; the server
// decides what is allowed. Beside the status, so that keeps arriving.
import { createProblems, reason } from './problems.ts';
import type { Panel } from './tick.ts';

const PANELS_MS = 10_000; // how often to look for panels joined or left
const NEXT_TIMEOUT_MS = 35_000; // the panel answers within 25 s
const POST_TIMEOUT_MS = 10_000;
const TRIES = 5;

type Deps = {
  readPanels(): Promise<Panel[]>;
  requestHost(request: object): Promise<{ ok: boolean; code?: unknown }>;
  fetch: typeof globalThis.fetch;
  log(line: string): void;
};
type Message = { id: string; op: string; expires_at?: number };

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) return resolve();
  const end = () => { clearTimeout(timer); signal.removeEventListener('abort', end); resolve(); };
  const timer = setTimeout(end, ms);
  signal.addEventListener('abort', end);
});

export function createWork({ readPanels, requestHost, fetch, log }: Deps) {
  const call = (panel: Panel, path: string, ms: number, signal: AbortSignal, body?: string) => fetch(`${panel.url}/agent/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${panel.token}`, ...(body && { 'content-type': 'application/json' }) },
    body,
    redirect: 'manual', // not followed: the token is for this address only
    signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]),
  });

  async function handle(message: Message): Promise<object> {
    try {
      return await requestHost(message);
    } catch {
      // A change may have happened all the same.
      return { ok: false, code: message.expires_at === undefined ? 'internal' : 'unconfirmed' };
    }
  }

  // True when the panel has the reply, or doesn't want it any more.
  async function deliver(panel: Panel, id: string, reply: object, signal: AbortSignal): Promise<boolean> {
    const body = JSON.stringify({ id, reply });
    for (let i = 0; i < TRIES && !signal.aborted; i++) {
      if (i > 0) await sleep(2_000, signal);
      try {
        const response = await call(panel, 'result', POST_TIMEOUT_MS, signal, body);
        await response.body?.cancel();
        if (response.ok || response.status === 404) return true;
      } catch { /* try again */ }
    }
    return false;
  }

  async function serve(panel: Panel, signal: AbortSignal) {
    const { problem, fine } = createProblems(log);
    const trouble = (line: string) => problem('next', `${panel.panel}: ${line}`);
    while (!signal.aborted) {
      let wait = 5_000;
      const started = performance.now();
      try {
        const response = await call(panel, 'next', NEXT_TIMEOUT_MS, signal);
        if (response.status === 200) {
          const message = await response.json() as Message;
          if (!/^[0-9a-f-]{36}$/.test(message?.id) || !/^[a-z.]{1,40}$/.test(message.op)) throw new Error('unreadable request');
          fine('next', `${panel.panel}: asking for work works again`);
          const reply = await handle(message) as { ok: boolean; code?: unknown };
          log(`${panel.panel}: ${message.op} ${message.id}: ${reply.ok ? 'ok' : /^[a-z_]{1,40}$/.test(String(reply.code)) ? reply.code : 'refused'}`);
          if (await deliver(panel, message.id, reply, signal)) wait = 0;
          else trouble('could not bring back a reply'); // the panel will ask again
        } else {
          await response.body?.cancel();
          if (response.status === 204) {
            fine('next', `${panel.panel}: asking for work works again`);
            wait = performance.now() - started < 1_000 ? 1_000 : 0; // never in a tight circle
          } else if (response.status === 404) {
            wait = 60_000;
            trouble('it only takes the status; a newer panel can also ask for things (404)');
          } else if (response.status === 401) {
            wait = 60_000; // tick.ts logs it
          } else {
            trouble(`could not ask what to do (answered ${response.status})`);
          }
        }
      } catch (error) {
        if (!signal.aborted) trouble(`could not ask what to do (${reason(error)})`);
      }
      if (wait) await sleep(wait, signal);
    }
  }

  // One loop for each joined panel; `signal` ends them all.
  return async (signal: AbortSignal): Promise<void> => {
    const loops = new Map<string, AbortController>();
    while (!signal.aborted) {
      const panels = await readPanels().catch(() => null); // tick.ts logs it
      if (panels) {
        const wanted = new Map(panels.map((panel) => [JSON.stringify(panel), panel]));
        for (const [key, loop] of loops) if (!wanted.has(key)) { loop.abort(); loops.delete(key); }
        for (const [key, panel] of wanted) {
          if (loops.has(key)) continue;
          const loop = new AbortController();
          loops.set(key, loop);
          void serve(panel, loop.signal);
        }
      }
      await sleep(PANELS_MS, signal);
    }
    for (const loop of loops.values()) loop.abort();
  };
}
