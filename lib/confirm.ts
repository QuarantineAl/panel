// What someone must type before a change: null when nothing. The page asks
// for it, and the panel checks it.
import type { ChangeOp } from './messages.ts';
import type { Component } from './report.ts';
import type { Values } from './componentSettings.ts';

export type Action = 'on' | 'off' | 'version' | 'set' | 'secret' | 'secret-undo' | 'machine-add' | 'first-save' | 'email';
// Settings, a mail server with its encrypted password, a secret encrypted for
// the server, the change to take back, or a new machine user with its first role.
export type Data = { values: Values } | { values: Record<string, string>; sealed: string } | { key: string; sealed: string } | { key: string; change: string } | { name: string; app: string; role: string };
// The others change what an app gets, not whether it runs.
export const switches = (action: Action): boolean => action === 'on' || action === 'off' || action === 'version';

export function mustType(op: ChangeOp, args: { email?: string; name?: string; app?: string; open?: boolean }, environment: string): string | null {
  if (op === 'person.remove') return args.email ?? '';
  if (op === 'machine.remove') return args.name ?? '';
  if (op === 'app.restart' && environment === 'prod') return args.app ?? '';
  if (op === 'signup.set' && args.open && environment === 'prod') return environment;
  return null;
}

// Parts of the platform that can be switched. A deploy never stops them, so
// turning one off has a step more. They have no version of their own.
export const SWITCHES = ['signoz', 'vpn'];

// On prod its name, because a deploy brings everything that is merged. An app's
// own name before it goes off there, and anywhere before the apps that use it
// lose it, or people the VPN.
export function mustTypeForComponent(action: Action, app: string, environment: string, used: boolean): string | null {
  const prod = environment === 'prod';
  if (action === 'off' && (prod || used || app === 'vpn')) return app;
  return prod ? environment : null;
}
export const usedBy = <C extends Pick<Component, 'name' | 'needs'> & ({ wanted: boolean } | { state: string })>(app: string, all: C[]): C[] =>
  all.filter((one) => one.needs.includes(app) && ('wanted' in one ? one.wanted : one.state !== 'off'));

// Whether a change that failed is still in git and not on the server. Then
// the next deploy brings it, whatever that one is for. `has`: the changes
// this server says it has.
export function onlyInGit(
  { id, action, version, result, failedStep, undo }: { id: string; action: Action; version: string; result: string | null; failedStep: string | null; undo: unknown },
  c: { on: boolean } & Pick<Component, 'version' | 'default_version'>,
  has: string[],
): boolean {
  if (result === 'done' || undo === null || failedStep === 'save' || failedStep === 'stop' || has.includes(id)) return false;
  if (!switches(action)) return true;
  const arrived = c.on === (action !== 'off') && (action === 'off' || c.version === version || (version === '' && c.version === c.default_version));
  return !arrived;
}
