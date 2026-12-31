// Encrypts a secret in the browser, for one server. The panel passes it on and
// can't open it. `lib/sealed.sh` in QuarantineAl/platform is the other side.
import { Encrypter } from 'age-encryption';

export type Place = { app: string; key: string; environment: string };

export const RECIPIENT = /^age1[02-9ac-hj-np-z]{58}$/;

// What someone pasted, as it should be saved. A line copied from a web page
// often brings a line break or a space along.
export function tidy(text: string): string {
  const value = text.replace(/\r\n?/g, '\n');
  return value.trim().includes('\n') ? value : value.trim();
}
export function badSecret(value: string): string | null {
  if (value === '') return 'Type the new value.';
  if (value.includes('\\n')) return 'This contains \\n, which the app would get as a line break. Paste it with real line breaks.';
  if (/[^\P{Cc}\n\t]/u.test(value) || !value.isWellFormed()) return 'This contains a character that can\'t be saved.';
  return value.length > 10_000 ? 'This is longer than 10000 characters.' : null;
}

export async function seal(recipient: string, { app, key, environment }: Place, value: string, now: number): Promise<string> {
  const encrypter = new Encrypter();
  encrypter.addRecipient(recipient);
  const sealed = await encrypter.encrypt(JSON.stringify({ app, key, environment, at: Math.floor(now / 1000), value }));
  return btoa(Array.from(sealed, (byte) => String.fromCharCode(byte)).join(''));
}
