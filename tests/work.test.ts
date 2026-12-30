import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTick, every, type Panel } from '../agent/tick.ts';
import { createWork } from '../agent/work.ts';

const ONE: Panel = { id: '0b6e2c1a-1111-4222-8333-444455556666', panel: 'https://panel.example.test', url: 'http://quarantine-panel:8080', token: 'tok_AAAAAAAAAAAAAAAAAAAAAAAA' };
const ID = '0b6e2c1a-1111-4222-8333-444455557777';
const REMOVE = { op: 'person.remove', id: ID, expires_at: 1, actor: 'alice@example.com', args: { user_id: '1', email: 'ana@example.com' } };
const LIST = { op: 'people.list', id: ID, args: { group: 'team' } };

let stop: AbortController;
beforeEach(() => { vi.useFakeTimers(); stop = new AbortController(); });
afterEach(() => { stop.abort(); vi.useRealTimers(); });

// A panel that hands out `messages`, then lets the agent wait 25 s each time.
function panel(messages: object[], over: { next?: () => number; result?: () => number } = {}) {
  const calls = { next: 0, results: [] as any[], status: 0 };
  const fetch = vi.fn(async (url: any, init: any) => {
    const path = String(url).split('/agent/v1/')[1];
    if (path === 'status') { calls.status++; return new Response(null, { status: 204 }); }
    if (path === 'result') {
      const status = over.result?.() ?? 204;
      if (status === 0) throw new TypeError(`fetch failed ${init.headers.authorization}`, { cause: { code: 'ECONNRESET' } });
      calls.results.push(JSON.parse(init.body));
      return new Response(null, { status });
    }
    calls.next++;
    const status = over.next?.();
    if (status) return new Response(null, { status });
    const message = messages.shift();
    if (message) return Response.json(message);
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response(null, { status: 204 })), 25_000);
      init.signal.addEventListener('abort', () => { clearTimeout(timer); reject(init.signal.reason); });
    });
  });
  return { calls, fetch };
}
function start(fetch: any, requestHost: (request: object) => Promise<any> = async () => ({ ok: true, result: { name: 'Findme' } }), readPanels = async () => [ONE]) {
  const logs: string[] = [];
  void createWork({ readPanels, requestHost, fetch, log: (line) => logs.push(line) })(stop.signal);
  return logs;
}

test('a request goes to the server as it is, and the reply back', async () => {
  const { calls, fetch } = panel([REMOVE, LIST]);
  const host = vi.fn(async () => ({ ok: true, result: { name: 'Findme' } }));
  const logs = start(fetch, host);
  await vi.advanceTimersByTimeAsync(100);
  expect(host.mock.calls).toEqual([[REMOVE], [LIST]]);
  expect(calls.results).toEqual([1, 2].map(() => ({ id: ID, reply: { ok: true, result: { name: 'Findme' } } })));
  expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: 'manual', headers: { authorization: `Bearer ${ONE.token}` } });
  expect(logs).toEqual([`${ONE.panel}: person.remove ${ID}: ok`, `${ONE.panel}: people.list ${ID}: ok`]);
});

test('the status keeps going out during a change of 30 seconds', async () => {
  const { calls, fetch } = panel([REMOVE]);
  start(fetch, async () => { await new Promise((r) => setTimeout(r, 30_000)); return { ok: true, result: {} }; });
  void every(10_000, createTick({ readPanels: async () => [ONE], requestHost: async () => ({}), fetch: fetch as never, log: () => {} }));
  await vi.advanceTimersByTimeAsync(29_000);
  expect([calls.status, calls.results.length]).toEqual([3, 0]);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(calls.results).toHaveLength(1);
});

test('an older panel is asked once a minute, and it is logged once', async () => {
  const { calls, fetch } = panel([], { next: () => 404 });
  const logs = start(fetch);
  await vi.advanceTimersByTimeAsync(59_000);
  expect(calls.next).toBe(1);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(calls.next).toBe(3);
  expect(logs).toEqual([`${ONE.panel}: it only takes the status; a newer panel can also ask for things (404)`]);
});

test('errors: a pause of 5 seconds, logged at the start and the end', async () => {
  const answers = [502, 502, 0];
  const { calls, fetch } = panel([], { next: () => answers.shift() ?? 0 });
  const logs = start(fetch);
  await vi.advanceTimersByTimeAsync(4_900);
  expect(calls.next).toBe(1);
  await vi.advanceTimersByTimeAsync(40_000);
  expect(logs).toEqual([`${ONE.panel}: could not ask what to do (answered 502)`, `${ONE.panel}: asking for work works again`]);
});

test('a panel that always answers at once does not keep the agent busy', async () => {
  const { calls, fetch } = panel([], { next: () => 204 });
  start(fetch);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(calls.next).toBeLessThanOrEqual(11);
});

test('a reply that does not arrive is sent again; the server is asked once', async () => {
  const answers = [0, 502, 204];
  const { calls, fetch } = panel([REMOVE], { result: () => answers.shift()! });
  const host = vi.fn(async () => ({ ok: true, result: {} }));
  const logs = start(fetch, host);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(calls.results).toHaveLength(2);
  expect(answers).toEqual([]);
  expect(host).toHaveBeenCalledOnce();
  expect(logs.join()).not.toMatch(/tok_|ana@|alice@|Findme/);
});

test('given up after five times, then it asks again', async () => {
  const { calls, fetch } = panel([REMOVE], { result: () => 502 });
  const logs = start(fetch);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(calls.results).toHaveLength(5);
  expect(calls.next).toBe(2);
  expect(logs).toContain(`${ONE.panel}: could not bring back a reply`);
});

test('the server does not answer: a change is "unconfirmed", a question failed', async () => {
  const { calls, fetch } = panel([REMOVE, LIST]);
  start(fetch, async () => { throw new Error('no answer'); });
  await vi.advanceTimersByTimeAsync(100);
  expect(calls.results.map(({ reply }) => reply)).toEqual([{ ok: false, code: 'unconfirmed' }, { ok: false, code: 'internal' }]);
});

test('something that is no request is not passed on', async () => {
  const { fetch } = panel([{ op: 'person.remove; rm', id: ID }, { op: 'status', id: 'x' }]);
  const host = vi.fn();
  start(fetch, host);
  await vi.advanceTimersByTimeAsync(12_000);
  expect(host).not.toHaveBeenCalled();
});

test('panels joined and left', async () => {
  let panels = [ONE];
  const { calls, fetch } = panel([]);
  start(fetch, undefined, async () => { if (!panels) throw new Error('damaged'); return panels; });
  await vi.advanceTimersByTimeAsync(1_000);
  panels = null as never; // unreadable for a moment: go on as before
  await vi.advanceTimersByTimeAsync(30_000);
  expect(calls.next).toBe(2);
  panels = [];
  await vi.advanceTimersByTimeAsync(10_000);
  const before = calls.next;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(calls.next).toBe(before);
  panels = [ONE];
  await vi.advanceTimersByTimeAsync(10_000);
  expect(calls.next).toBe(before + 1);
});
