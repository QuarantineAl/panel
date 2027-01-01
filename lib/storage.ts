// The address of a backup storage, from what someone typed. The server checks
// it again (`lib/panelbackup.sh` in QuarantineAl/platform).
export type Storage =
  | { kind: 'rest'; address: string; user: string; password: string }
  | { kind: 'sftp'; address: string; user: string; folder: string };

const REST = /^rest:https?:\/\/([A-Za-z0-9._~%-]+(:[A-Za-z0-9._~%-]*)?@)?[A-Za-z0-9][A-Za-z0-9.-]*(:[0-9]{1,5})?(\/[A-Za-z0-9._~%/-]*)?$/;
const SFTP = /^sftp:[A-Za-z0-9_][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9.-]*:\/?[A-Za-z0-9._][A-Za-z0-9._/-]*$/;

// What is wrong with each field of an SFTP storage, in words.
export const sftpProblems = ({ address, user, folder }: Record<'address' | 'user' | 'folder', string>) => ({
  address: /^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(address.trim()) ? undefined : 'Write only its name, like backup.example.com, without a port.',
  user: /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(user.trim()) ? undefined : 'This can\'t be a user\'s name.',
  folder: /^\/?[A-Za-z0-9._][A-Za-z0-9._/-]*$/.test(folder.trim()) ? undefined : 'A folder looks like /srv/backups/prod. Without the first / it is in the user\'s own folder.',
});

const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (one) => `%${one.charCodeAt(0).toString(16)}`);

// Null: that can't be one.
export function storageAddress(storage: Storage): string | null {
  const typed = storage.address.trim();
  if (storage.kind === 'sftp') {
    const address = `sftp:${storage.user.trim()}@${typed}:${storage.folder.trim()}`;
    return SFTP.test(address) ? address : null;
  }
  const { user, password } = storage;
  const plain = typed.replace(/^rest:/, '');
  if (password && !user) return null;
  const address = `rest:${user ? plain.replace('://', `://${encode(user)}${password && `:${encode(password)}`}@`) : plain}`;
  return REST.test(address) ? address : null;
}
