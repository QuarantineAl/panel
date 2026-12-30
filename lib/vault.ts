// Seals what the database must not show, like GitHub's key: a copy of the
// database alone, such as a backup, is then not enough to use it.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const hasVault = () => (process.env.PANEL_ENCRYPTION_KEY ?? '').length >= 32;
function key(): Buffer {
  if (!hasVault()) throw new Error('PANEL_ENCRYPTION_KEY is not set');
  return createHash('sha256').update(process.env.PANEL_ENCRYPTION_KEY!).digest();
}

export function seal(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64');
}

export function unseal(sealed: string): string {
  const bytes = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}
