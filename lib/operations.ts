// What the panel asks of servers. An agent fetches one request at a time and
// brings back the reply. Requests wait in memory only: one panel runs, and
// the people in a reply must not end up in the database. A change also has
// its entry in the history, which outlives a restart.
import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';
import { addEntry } from './history.ts';
import type { Admin } from './identity.ts';
import { readReply, type Args, type ChangeOp, type Message, type ReadOp, type Reply, type Result } from './messages.ts';

const READ_MS = 20_000;
const POLL_MS = 25_000; // under the 60 s of Traefik and the 100 s of Cloudflare
const VALID_MS = 60_000; // a server that gets a change later than this refuses it
const SILENT_MS = 100_000; // after that, how long we wait to hear how it ended

type Waiting = { message: Message; answered?(reply: unknown): void };
type Queue = { list: Waiting[]; agents: Set<() => void> };

// On globalThis, because Next loads this file once for each route.
const shared = globalThis as { panelQueues?: Map<string, Queue> };
function queueOf(serverId: string): Queue {
  const queues = (shared.panelQueues ??= new Map());
  let queue = queues.get(serverId);
  if (!queue) queues.set(serverId, (queue = { list: [], agents: new Set() }));
  return queue;
}
function put(serverId: string, waiting: Waiting) {
  const queue = queueOf(serverId);
  queue.list.push(waiting);
  for (const wake of queue.agents) wake();
}
function drop(serverId: string, id: string): Waiting | undefined {
  const { list } = queueOf(serverId);
  const at = list.findIndex(({ message }) => message.id === id);
  return at < 0 ? undefined : list.splice(at, 1)[0];
}

export function ask<Op extends ReadOp>(serverId: string, op: Op, args: Args<Op>): Promise<Reply<Result<Op>>> {
  const id = randomUUID();
  return new Promise((resolve) => {
    const none = () => { drop(serverId, id); resolve({ ok: false, code: 'no_answer' }); };
    const timer = setTimeout(none, READ_MS);
    put(serverId, {
      message: { op, id, args },
      answered(reply) { clearTimeout(timer); resolve(readReply(op, reply) ?? { ok: false, code: 'no_answer' }); },
    });
  });
}

// `app` is its title, where the history should say that.
export async function startChange<Op extends ChangeOp>(db: Db, serverId: string, op: Op, args: Args<Op>, actor: Admin, app?: string): Promise<string> {
  const id = randomUUID();
  const at = new Date();
  const { target, detail } = describe(args);
  await addEntry(db.query, { at, actor, action: op, serverId, operationId: id, target, detail: app ? { ...detail, app } : detail });
  setTimeout(() => {
    drop(serverId, id);
    db.query("UPDATE audit_log SET result = 'unconfirmed' WHERE operation_id = $1 AND result IS NULL", [id])
      .catch((error: Error) => console.error(`history: ${error.message}`));
  }, VALID_MS + SILENT_MS).unref();
  put(serverId, { message: { op, id, args, expires_at: Math.floor((at.getTime() + VALID_MS) / 1000), actor: actor.email ?? actor.id } });
  return id;
}

// For the history: never a person's name. A program's is all it has.
export function describe(args: object): { target: string | null; detail: object } {
  const { email, name, app, role, roles, open } = args as { email?: string; name?: string; app?: string; role?: string; roles?: object[]; open?: boolean };
  return { target: email ?? name ?? null, detail: { app, role, open, roles: roles?.length ? roles : undefined } };
}

// What the server's agent should do now, or null after 25 s. The first one is
// given again until its reply is here, because the agent may have lost it on
// the way; the server knows the id and does it once.
export async function takeNext(serverId: string, signal: AbortSignal): Promise<Message | null> {
  const queue = queueOf(serverId);
  if (!queue.list.length && !signal.aborted) {
    await new Promise<void>((resolve) => {
      const wake = () => { clearTimeout(timer); queue.agents.delete(wake); signal.removeEventListener('abort', wake); resolve(); };
      const timer = setTimeout(wake, POLL_MS);
      queue.agents.add(wake);
      signal.addEventListener('abort', wake);
    });
  }
  return queue.list[0]?.message ?? null;
}

// False when this server was never asked that, or nobody waits for it now.
export async function finish(db: Db, serverId: string, id: string, reply: unknown): Promise<boolean> {
  const waiting = queueOf(serverId).list.find(({ message }) => message.id === id);
  if (waiting?.answered) {
    drop(serverId, id);
    waiting.answered(reply);
    return true;
  }
  const [entry] = await db.query<{ action: ChangeOp }>('SELECT action FROM audit_log WHERE operation_id = $1 AND server_id = $2', [id, serverId]);
  if (!entry) return false;
  const answer = readReply(entry.action, reply);
  // A late reply still corrects "unconfirmed". What is known stays.
  await db.query(
    `UPDATE audit_log SET result = $2, finished_at = $3, detail = detail || $4::jsonb
     WHERE operation_id = $1 AND (result IS NULL OR result = 'unconfirmed')`,
    [id, !answer ? 'unconfirmed' : answer.ok ? 'done' : answer.code, new Date(), JSON.stringify(answer?.ok ? { result: answer.result } : {})]);
  drop(serverId, id); // only now: until it is written down, it can come again
  return true;
}

export type ChangeState = { state: 'waiting' | 'done' | 'refused' | 'unconfirmed'; code?: string; result?: object };

export async function changeState(db: Db, id: string): Promise<ChangeState | null> {
  const [entry] = await db.query<{ result: string | null; detail: { result?: object } }>('SELECT result, detail FROM audit_log WHERE operation_id = $1', [id]);
  if (!entry) return null;
  if (entry.result === null) return { state: 'waiting' };
  if (entry.result === 'done') return { state: 'done', result: entry.detail.result ?? {} };
  if (entry.result === 'unconfirmed') return { state: 'unconfirmed', code: 'unconfirmed' };
  return { state: 'refused', code: entry.result };
}
