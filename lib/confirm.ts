// What someone must type before a change: null when nothing. The page asks
// for it, and the panel checks it.
import type { ChangeOp } from './messages.ts';

export function mustType(op: ChangeOp, args: { email?: string; open?: boolean }, environment: string): string | null {
  if (op === 'person.remove') return args.email ?? '';
  if (op === 'signup.set' && args.open && environment === 'prod') return environment;
  return null;
}
