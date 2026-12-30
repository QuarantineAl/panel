// The agent's work: every tick, read which panels this server has joined, ask
// the server for its status, and send it to each of them.
import { access, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createProblems, reason } from './problems.ts';

// An entry of panels.json, written by `quarantine panel join`: `panel` is the
// address people use, `url` where to send the status.
export type Panel = { id: string; panel: string; url: string; token: string };

const POST_TIMEOUT_MS = 5_000;

export async function readPanels(file: string): Promise<Panel[]> {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT') {
      const folder = dirname(file);
      await access(folder).catch(() => { throw new Error(`the folder ${folder} is missing; is it mounted?`); });
      return []; // nothing joined yet
    }
    throw new Error(`cannot read panels.json (${code})`);
  }
  try {
    const panels = JSON.parse(text);
    if (Array.isArray(panels) && panels.every(isPanel)) return panels;
  } catch {
    // JSON.parse quotes the text, which holds tokens: say only what follows
  }
  throw new Error('panels.json is damaged; on the server, move it away and join again');
}

function isPanel(value: any): value is Panel {
  return typeof value?.id === 'string' && typeof value.panel === 'string'
    && typeof value.token === 'string' && /^[A-Za-z0-9_-]{20,200}$/.test(value.token)
    && typeof value.url === 'string' && isSafeUrl(value.url);
}

// Without https the token could be read on the way. A name without a dot
// (quarantine-panel, localhost) never leaves the server.
function isSafeUrl(text: string): boolean {
  const url = URL.parse(text);
  return url?.protocol === 'https:' || (url?.protocol === 'http:' && /^[a-z0-9-]+$/.test(url.hostname));
}

// The status in the server's reply.
export function readStatus(reply: any): object {
  if (reply?.ok === false) throw new Error(`${reply.code}: ${reply.error}`);
  const status = reply?.status;
  if (reply?.ok !== true || typeof status !== 'object' || status === null || Array.isArray(status)) throw new Error('unreadable answer');
  return status;
}

type Deps = {
  readPanels(): Promise<Panel[]>;
  requestHost(): Promise<unknown>;
  fetch: typeof globalThis.fetch;
  log(line: string): void;
};

export function createTick({ readPanels, requestHost, fetch, log }: Deps): () => Promise<void> {
  const { problem, fine, forget } = createProblems(log);

  async function send({ panel, url, token }: Panel, body: string) {
    let response;
    try {
      response = await fetch(`${url}/agent/v1/status`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body,
        redirect: 'manual', // not followed: the token is for this address only
        signal: AbortSignal.timeout(POST_TIMEOUT_MS),
      });
      await response.body?.cancel();
    } catch (error) {
      return problem(panel, `${panel}: could not send the status (${reason(error)})`);
    }
    if (response.ok) return fine(panel, `${panel}: working again`);
    problem(panel, response.status === 401
      ? `${panel}: this server was removed from the panel, or its token is wrong; join again (401)`
      : `${panel}: could not send the status (answered ${response.status})`);
  }

  return async () => {
    let panels;
    try {
      panels = await readPanels();
    } catch (error) {
      return problem('panels', `this server: ${(error as Error).message}`);
    }
    if (panels.length === 0) {
      return problem('panels', 'this server has not joined a panel yet; on the server, run: quarantine panel join <url>');
    }
    fine('panels');
    forget((about) => about !== 'status' && !panels.some(({ panel }) => panel === about)); // left

    let status: unknown;
    try {
      status = await requestHost();
      fine('status', 'this server: status works again');
    } catch (error) {
      problem('status', `this server: could not read the status (${(error as Error).message})`);
      status = { schema: 1, error: 'status_unavailable' };
    }
    const body = JSON.stringify(status);
    await Promise.all(panels.map((panel) => send(panel, body)));
  };
}

// Runs `tick` every `ms`, never two at once: after a slow one, the next
// starts right away.
export async function every(ms: number, tick: () => Promise<void>): Promise<never> {
  for (;;) {
    const started = performance.now();
    await tick();
    const wait = ms - (performance.now() - started);
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}
