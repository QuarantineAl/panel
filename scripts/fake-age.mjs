// The pretended servers' key, a new one each time.
import { Decrypter, generateX25519Identity, identityToRecipient } from 'age-encryption';

const IDENTITY = await generateX25519Identity();
export const RECIPIENT = await identityToRecipient(IDENTITY);

export async function open(sealed) {
  const decrypter = new Decrypter();
  decrypter.addIdentity(IDENTITY);
  return JSON.parse(await decrypter.decrypt(Uint8Array.from(atob(sealed), (one) => one.charCodeAt(0)), 'text'));
}
