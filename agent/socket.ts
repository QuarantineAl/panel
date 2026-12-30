// Asks the server, over the unix socket of `quarantine panel api`: one JSON
// line out, one JSON line back.
import { createConnection } from 'node:net';

// Far more than any real answer; the panel itself takes 1 MB.
const MAX_REPLY_BYTES = 4 * 1024 * 1024;

export type Reply = { ok: boolean; [key: string]: unknown };

export function requestHost(request: object, opts: { socketPath: string; timeoutMs: number }): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const socket = createConnection(opts.socketPath);
    const timer = setTimeout(() => fail('no answer'), opts.timeoutMs);

    const end = () => { clearTimeout(timer); socket.off('close', finish); socket.destroy(); };
    const fail = (reason: string) => { end(); reject(new Error(reason)); };
    const finish = () => {
      end();
      try { resolve(readReply(Buffer.concat(chunks).toString('utf8'))); } catch (error) { reject(error); }
    };

    socket.on('connect', () => socket.write(`${JSON.stringify(request)}\n`));
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      size += chunk.length;
      if (size > MAX_REPLY_BYTES) fail('answer too long');
      else if (chunk.includes(10)) finish(); // 10 is a newline
    });
    socket.on('error', (error: NodeJS.ErrnoException) => fail(error.code ?? 'socket error'));
    socket.on('close', finish);
  });
}

function readReply(text: string): Reply {
  let reply;
  try { reply = JSON.parse(text.split('\n')[0]); } catch { /* said below */ }
  if (typeof reply?.ok !== 'boolean') throw new Error('unreadable answer');
  return reply;
}
