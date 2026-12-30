// The agent's work: every tick, read which panels this server has joined, ask
// the server for its status, and send it to each of them.
import { access, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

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

type Deps = {
  readPanels(): Promise<Panel[]>;
  requestHost(): Promise<unknown>;
  fetch: typeof globalThis.fetch;
  log(line: string): void;
};

export function createTick({ readPanels, requestHost, fetch, log }: Deps): () => Promise<void> {
  // A tick runs every 10 seconds: log a problem when it starts and when it
  // ends, not every time. Kept: what was logged since it last worked.
  const problems = new Map<string, Set<string>>();
  const problem = (about: string, line: string) => {
    const logged = problems.get(about) ?? new Set();
    if (!logged.has(line)) log(line);
    problems.set(about, logged.add(line));
  };
  const fine = (about: string, line?: string) => {
    if (problems.delete(about) && line) log(line);
  };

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
      // Not error.message: it can quote the request, token included.
      const { name, cause } = error as Error;
      const code = (cause as NodeJS.ErrnoException | undefined)?.code;
      return problem(panel, `${panel}: could not send the status (${name === 'TimeoutError' ? 'no answer' : code ?? name})`);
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
    for (const about of problems.keys()) {
      if (about !== 'status' && !panels.some(({ panel }) => panel === about)) problems.delete(about); // left
    }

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
