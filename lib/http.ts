// The token of an agent, or '' without one.
export const bearer = (request: Request): string => request.headers.get('authorization')?.match(/^Bearer (\S{1,300})$/)?.[1] ?? '';

// Reads a JSON body of a limited size: `too-big` past it, undefined when it
// is not JSON.
export async function readJson(request: Request, maxBytes: number): Promise<unknown | 'too-big'> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > maxBytes) return 'too-big';
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return undefined; }
}
