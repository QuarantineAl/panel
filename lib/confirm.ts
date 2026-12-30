// What someone must type before a change: null when nothing. The page asks
// for it, and the panel checks it.
import type { ChangeOp } from './messages.ts';
import type { Component } from './report.ts';

export function mustType(op: ChangeOp, args: { email?: string; open?: boolean }, environment: string): string | null {
  if (op === 'person.remove') return args.email ?? '';
  if (op === 'signup.set' && args.open && environment === 'prod') return environment;
  return null;
}

// On prod its name, because a deploy brings everything that is merged. And an
// app's own name before the apps that use it lose it.
export function mustTypeForComponent(action: 'on' | 'off' | 'version', app: string, environment: string, used: boolean): string | null {
  if (environment === 'prod') return environment;
  return action === 'off' && used ? app : null;
}
export const usedBy = <C extends Pick<Component, 'name' | 'needs'> & ({ wanted: boolean } | { state: string })>(app: string, all: C[]): C[] =>
  all.filter((one) => one.needs.includes(app) && ('wanted' in one ? one.wanted : one.state !== 'off'));
