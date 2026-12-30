// Asks the server for its status, over the unix socket of `quarantine panel
// api`: one JSON line out, one JSON line back.
import { createConnection } from 'node:net';

// Far more than any real status; the panel itself takes 256 KB.
const MAX_REPLY_BYTES = 4 * 1024 * 1024;

export function requestHost(op: 'status', opts: { socketPath: string; timeoutMs: number }): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const socket = createConnection(opts.socketPath);
    const timer = setTimeout(() => fail('no answer'), opts.timeoutMs);

    const end = () => { clearTimeout(timer); socket.off('close', finish); socket.destroy(); };
    const fail = (reason: string) => { end(); reject(new Error(reason)); };
    const finish = () => {
      end();
      try { resolve(readStatus(Buffer.concat(chunks).toString('utf8'))); } catch (error) { reject(error); }
    };

    socket.on('connect', () => socket.write(`${JSON.stringify({ op })}\n`));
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

function readStatus(text: string): object {
  let reply;
  try { reply = JSON.parse(text.split('\n')[0]); } catch { throw new Error('unreadable answer'); }
  if (reply?.ok === false) throw new Error(`${reply.code}: ${reply.error}`);
  const status = reply?.status;
  if (reply?.ok !== true || typeof status !== 'object' || status === null || Array.isArray(status)) {
    throw new Error('unreadable answer');
  }
  return status;
}
