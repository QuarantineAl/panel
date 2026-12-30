import { mkdtemp, rename, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { requestHost } from '../agent/socket.ts';
import { createTick, every, readPanels, readStatus, type Panel } from '../agent/tick.ts';
import { startFakeHost, status } from '../scripts/fake-host.mjs';

const ONE: Panel = { id: '0b6e2c1a-1111-4222-8333-444455556666', panel: 'https://panel.example.test', url: 'http://quarantine-panel:8080', token: 'tok_AAAAAAAAAAAAAAAAAAAAAAAA' };
const TWO: Panel = { id: '1b6e2c1a-1111-4222-8333-444455556666', panel: 'https://panel.example.org', url: 'https://panel.example.org', token: 'tok_BBBBBBBBBBBBBBBBBBBBBBBB' };

let dir: string;
let servers: Server[] = [];
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'panel-')); });
afterEach(() => { servers.forEach((s) => s.close()); servers = []; vi.useRealTimers(); });

const reply = (code: number) => new Response(null, { status: code });

function setup(over: Partial<Parameters<typeof createTick>[0]> = {}) {
  const logs: string[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async () => reply(204));
  const tick = createTick({
    readPanels: async () => [ONE, TWO],
    requestHost: async () => status,
    fetch,
    log: (line) => logs.push(line),
    ...over,
  });
  return { tick, fetch, logs };
}
const sent = (fetch: ReturnType<typeof setup>['fetch'], n = 0) => {
  const [url, init] = fetch.mock.calls[n];
  return { url, init, body: JSON.parse(init!.body as string) };
};

describe('one tick', () => {
  test('asks the host once and sends the status to every panel', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const requestHost = vi.fn(async () => status);
    const { tick, fetch } = setup({ requestHost });
    await tick();
    expect(requestHost).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    const first = sent(fetch);
    expect(first.url).toBe('http://quarantine-panel:8080/agent/v1/status');
    expect(first.init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { authorization: `Bearer ${ONE.token}`, 'content-type': 'application/json' } });
    expect(first.init!.signal).toBe(timeout.mock.results[0].value);
    expect(timeout.mock.calls).toEqual([[5_000], [5_000]]);
    timeout.mockRestore();
    expect(first.body).toEqual(status);
    expect(sent(fetch, 1)).toMatchObject({ url: 'https://panel.example.org/agent/v1/status', init: { headers: { authorization: `Bearer ${TWO.token}` } } });
  });

  test('one panel failing does not stop the other', async () => {
    const posted: string[] = [];
    const { tick, logs } = setup({
      fetch: async (url) => {
        if (String(url).startsWith(ONE.url)) throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
        posted.push(String(url));
        return reply(204);
      },
    });
    await tick();
    expect(posted).toEqual(['https://panel.example.org/agent/v1/status']);
    expect(logs).toEqual(['https://panel.example.test: could not send the status (ECONNREFUSED)']);
  });

  test('a host that does not answer is reported, never the old status', async () => {
    let up = true;
    const { tick, fetch, logs } = setup({ readPanels: async () => [ONE], requestHost: async () => { if (!up) throw new Error('no answer'); return status; } });
    await tick();
    up = false;
    await tick();
    expect(sent(fetch, 1).body).toEqual({ schema: 1, error: 'status_unavailable' });
    expect(logs).toEqual(['this server: could not read the status (no answer)']);
    up = true;
    await tick();
    expect(logs[1]).toBe('this server: status works again');
  });

  test('not joined: asks nobody, says so once', async () => {
    const requestHost = vi.fn(async () => status);
    const { tick, fetch, logs } = setup({ readPanels: async () => [], requestHost });
    await tick();
    await tick();
    expect(requestHost).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(logs).toEqual(['this server has not joined a panel yet; on the server, run: quarantine panel join <url>']);
  });

  test('a problem is logged once, and again after it was gone', async () => {
    const codes = [401, 401, 401, 204, 401];
    const { tick, logs } = setup({ readPanels: async () => [ONE], fetch: async () => reply(codes.shift()!) });
    for (let i = 0; i < 5; i++) await tick();
    const refused = 'https://panel.example.test: this server was removed from the panel, or its token is wrong; join again (401)';
    expect(logs).toEqual([refused, 'https://panel.example.test: working again', refused]);
  });

  test('two problems taking turns are logged once each', async () => {
    let n = 0;
    const { tick, logs } = setup({ readPanels: async () => [ONE], fetch: async () => reply(n++ % 2 ? 502 : 503) });
    for (let i = 0; i < 6; i++) await tick();
    expect(logs).toHaveLength(2);
  });

  test('after leaving and joining again, a problem is logged again', async () => {
    let panels = [ONE];
    const { tick, logs } = setup({ readPanels: async () => panels, fetch: async () => reply(401) });
    await tick();
    panels = [TWO];
    await tick();
    panels = [ONE];
    await tick();
    expect(logs.filter((line) => line.startsWith(ONE.panel))).toHaveLength(2);
  });

  test('other answers that are not a success are logged', async () => {
    const { tick, logs } = setup({ readPanels: async () => [ONE], fetch: async () => reply(503) });
    await tick();
    expect(logs).toEqual(['https://panel.example.test: could not send the status (answered 503)']);
  });

  test('an unreadable panels file: no request, no crash', async () => {
    const { tick, fetch, logs } = setup({ readPanels: async () => { throw new Error('panels.json is damaged'); } });
    await tick();
    await tick();
    expect(fetch).not.toHaveBeenCalled();
    expect(logs).toEqual(['this server: panels.json is damaged']);
  });

  test('no log line contains a token', async () => {
    const { tick, logs } = setup({
      fetch: async (_url, init) => { throw new TypeError(`bad header ${new Headers(init!.headers).get('authorization')}`); },
      requestHost: async () => { throw new Error('no answer'); },
    });
    await tick();
    expect(logs).toHaveLength(3);
    expect(logs.join('\n')).not.toContain('tok_');
  });
});

describe('panels.json', () => {
  const file = () => join(dir, 'panels.json');
  test('missing or empty list: no panels', async () => {
    expect(await readPanels(file())).toEqual([]);
    await writeFile(file(), '[]');
    expect(await readPanels(file())).toEqual([]);
  });
  test('no folder: not mounted, which joining again would not fix', async () => {
    await expect(readPanels(join(dir, 'config', 'panels.json'))).rejects.toThrow(`the folder ${join(dir, 'config')} is missing; is it mounted?`);
  });
  test('cannot be opened', async () => {
    await expect(readPanels(dir)).rejects.toThrow('cannot read panels.json (EISDIR)');
  });
  test('is read again each time, also after being replaced', async () => {
    await writeFile(file(), JSON.stringify([ONE]));
    expect(await readPanels(file())).toEqual([ONE]);
    await writeFile(join(dir, 'new'), JSON.stringify([ONE, TWO]));
    await rename(join(dir, 'new'), file());
    expect(await readPanels(file())).toEqual([ONE, TWO]);
  });
  test.each([
    ['an empty file', ''],
    ['not JSON', '{broken'],
    ['not a list', '{}'],
    ['no token', JSON.stringify([{ ...ONE, token: undefined }])],
    ['a token that is not one', JSON.stringify([{ ...ONE, token: 'a\nb' }])],
    ['not an address', JSON.stringify([{ ...ONE, url: 'panel' }])],
    ['a token sent in the clear over the internet', JSON.stringify([{ ...ONE, url: 'http://panel.example.test' }])],
  ])('%s is an error without its content', async (_name, text) => {
    await writeFile(file(), text);
    const error = await readPanels(file()).then(() => null, (e: Error) => e);
    expect(error?.message).toBe('panels.json is damaged; on the server, move it away and join again');
  });
});

describe('asking the host', () => {
  const socketPath = () => join(dir, 's');
  const ask = async (timeoutMs = 2000) => readStatus(await requestHost({ op: 'status' }, { socketPath: socketPath(), timeoutMs }));
  const raw = (handler: Parameters<typeof createServer>[1]) =>
    new Promise<void>((resolve) => { servers.push(createServer(handler).listen(socketPath(), resolve)); });

  test('returns the status', async () => {
    servers.push(await startFakeHost(socketPath()));
    expect(await ask()).toEqual(status);
  });
  test('no socket', async () => { await expect(ask()).rejects.toThrow('ENOENT'); });
  test('an error reply gives its reason', async () => {
    servers.push(await startFakeHost(socketPath(), 'broken'));
    await expect(ask()).rejects.toThrow('internal: could not read the status');
  });
  test('no answer in time', async () => {
    servers.push(await startFakeHost(socketPath(), 'silent'));
    await expect(ask(50)).rejects.toThrow('no answer');
    // and hangs up: nothing piles up on the server
    await vi.waitFor(async () => {
      expect(await new Promise((r) => servers[0].getConnections((_e, n) => r(n)))).toBe(0);
    });
  });
  test('a reply in pieces, split inside a letter', async () => {
    const bytes = Buffer.from('{"ok":true,"status":{"title":"é"}}\n');
    const cut = bytes.indexOf(0xc3) + 1;
    await raw((s) => { s.write(bytes.subarray(0, cut)); setTimeout(() => s.end(bytes.subarray(cut)), 20); });
    expect(await ask()).toEqual({ title: 'é' });
  });
  test.each([
    ['nothing', ''],
    ['half a reply', '{"ok":true,"sta'],
    ['not JSON', 'nope\n'],
    ['no status', '{"ok":true}\n'],
    ['a status that is not an object', '{"ok":true,"status":[]}\n'],
    ['null', 'null\n'],
  ])('%s is an error', async (_name, text) => {
    await raw((s) => { s.on('error', () => {}); s.end(text); });
    await expect(ask()).rejects.toThrow('unreadable answer');
  });
  test('a reply without end is cut off', async () => {
    await raw((s) => { s.on('error', () => {}); const more = () => { while (s.writable && s.write('x'.repeat(65536))); }; s.on('drain', more); more(); });
    await expect(ask()).rejects.toThrow('answer too long');
  });
});

test('the loop waits for a slow tick, and otherwise keeps its pace', async () => {
  vi.useFakeTimers();
  const starts: number[] = [];
  const t0 = Date.now();
  let running = 0;
  void every(10_000, async () => {
    expect(++running).toBe(1);
    starts.push(Date.now() - t0);
    await new Promise((r) => setTimeout(r, starts.length === 2 ? 14_000 : 3_000));
    running--;
  });
  await vi.advanceTimersByTimeAsync(35_000);
  // The shortest wait a timer knows is 1 ms.
  expect(starts).toEqual([0, 10_000, 24_001, 34_001]);
});
