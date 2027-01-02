// What the panel and a server say to each other about people. The other side
// is `lib/panel.sh` in QuarantineAl/platform.
import { z } from 'zod';
import { secretSchema, settingSchema } from './componentSettings.ts';

// Shown on the page: no control characters, and not endless.
const shown = z.string().transform((value) => value.replace(/\p{Cc}+/gu, ' ').slice(0, 300).toWellFormed());
const typed = z.string().trim().min(1).max(100).regex(/^\P{Cc}*$/u).refine((value) => value.isWellFormed());
const userId = z.string().regex(/^[0-9]{1,30}$/);
export const emailSchema = z.string().trim().regex(/^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,}$/);
const role = z.object({ app: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/), role: z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/) });
const shownRole = z.object({ app: shown, role: shown });

const person = z.object({
  user_id: userId, email: shown, email_verified: z.boolean(), name: shown, state: shown,
  team: z.boolean(), zitadel_admin: z.boolean(), shared_email: z.boolean(), roles: z.array(shownRole).max(1000),
});
const app = z.object({ app: shown, title: shown, open: z.boolean(), note: shown, roles: z.array(z.object({ key: shown, title: shown })).max(1000) });
const signup = z.object({ open: z.boolean(), switchable: z.boolean() });
// An account for a program. `saved`: the server has its password.
const machine = z.object({ user_id: userId, name: shown, locked: z.boolean(), saved: z.boolean(), roles: z.array(shownRole).max(1000) });
export type Machine = z.infer<typeof machine>;
export const MACHINE_NAME = /^[a-z][a-z0-9-]{0,62}$/; // of a new one
export type Person = z.infer<typeof person>;
export type App = z.infer<typeof app>;
export type Signup = z.infer<typeof signup>;

const who = z.object({ user_id: userId, email: emailSchema });
const which = z.object({ user_id: userId, name: z.string().regex(/^[A-Za-z0-9._-]{1,200}$/) });
const nothing = z.object({});
const commit = z.string().regex(/^[0-9a-f]{40}$/);

export const READS = {
  'people.list': {
    args: z.object({ group: z.enum(['team', 'apps']), search: z.string().max(100).regex(/^\P{Cc}*$/u), offset: z.number().int().min(0).max(1_000_000), limit: z.number().int().min(1).max(50) }),
    result: z.object({ total: z.number().int().nonnegative(), people: z.array(person).max(50) }),
  },
  'people.apps': { args: nothing, result: z.object({ apps: z.array(app).max(200) }) },
  'signup.get': { args: nothing, result: signup },
  'machine.list': { args: nothing, result: z.object({ machines: z.array(machine).max(500), users: z.array(z.string().regex(/^[a-z][a-z0-9-]{0,62}$/)).max(200) }) },
  // What a component declares, and what this server has now.
  'settings.get': {
    args: z.object({ app: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/) }),
    result: z.object({
      settings: z.array(settingSchema).max(100),
      // Never a value. `recipient` is the server's public key. Since platform 1.36.0.
      secrets: z.array(secretSchema).max(100).default([]), recipient: z.string().regex(/^(age1[0-9a-z]{58})?$/).default(''), problem: shown.default(''),
    }),
  },
  // How far the first setup is. `fresh`: made with `quarantine setup`.
  'setup.get': {
    args: nothing,
    result: z.object({
      fresh: z.boolean(), git: z.enum(['local', 'app', 'connected', 'saved']), app: shown, repository: shown, email: z.boolean(),
      backup: z.object({ state: z.enum(['off', 'waiting', 'on']), last: shown, public_key: shown }),
      job: z.object({ name: shown, state: z.enum(['running', 'done', 'failed']), step: shown, error: z.string().max(500) }).nullable(),
      recipient: z.string().regex(/^age1[0-9a-z]{58}$/),
    }),
  },
  // What a deploy would bring: merged, and not on this server yet.
  'deploy.pending': {
    args: nothing,
    result: z.object({ base: commit, head: commit, more: z.boolean(), commits: z.array(z.object({ sha: commit, title: shown })).max(50) }),
  },
};
export const CHANGES = {
  'person.add': {
    args: z.object({ email: emailSchema, given_name: typed, family_name: typed, roles: z.array(role).max(10) }),
    result: z.object({ user_id: userId, email_sent: z.boolean(), roles_failed: z.array(shownRole).max(10) }),
  },
  'person.invite': { args: who, result: nothing },
  'person.grant': { args: who.extend(role.shape), result: nothing },
  'person.revoke': { args: who.extend(role.shape), result: nothing },
  'person.remove': { args: who, result: nothing },
  'machine.grant': { args: which.extend(role.shape), result: nothing },
  'machine.revoke': { args: which.extend(role.shape), result: nothing },
  'machine.remove': { args: which, result: nothing },
  'signup.set': { args: z.object({ open: z.boolean() }), result: signup },
  // The server's own app on GitHub. The code works once, and is never kept.
  'github.create': { args: z.object({ organization: z.string(), code: z.string() }), result: z.object({ slug: z.string().regex(/^[a-z0-9-]{1,100}$/) }) },
  'github.connect': { args: nothing, result: z.object({ job: shown }) },
  // Restarts its containers as they are. Since platform 1.42.0.
  'app.restart': { args: z.strictObject({ app: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/) }), result: nothing },
  // To the admin who asks: the panel fills in the address.
  'smtp.test': { args: z.object({ email: emailSchema }), result: nothing },
  // The storage's address, encrypted in the browser. Without it: the same once more.
  'backup.set': { args: z.strictObject({ sealed: z.string().max(20_000).regex(/^[A-Za-z0-9+/]+=*$/).optional() }), result: z.object({ job: shown }) },
};
export type ReadOp = keyof typeof READS;
export type Pending = z.infer<(typeof READS)['deploy.pending']['result']>;
export type ChangeOp = keyof typeof CHANGES;
export type Args<Op extends ReadOp | ChangeOp> = z.infer<(typeof READS & typeof CHANGES)[Op]['args']>;
export type Result<Op extends ReadOp | ChangeOp> = z.infer<(typeof READS & typeof CHANGES)[Op]['result']>;

// What an agent carries to its server. A read has only the first three.
export type Message = { op: string; id: string; args: object; expires_at?: number; actor?: string };

const refusal = z.object({ ok: z.literal(false), code: z.string().regex(/^[a-z_]{1,40}$/) });
export type Reply<T> = { ok: true; result: T } | { ok: false; code: string };

// The reply in its expected form, or null.
export function readReply<Op extends ReadOp | ChangeOp>(op: Op, reply: unknown): Reply<Result<Op>> | null {
  const { result } = { ...READS, ...CHANGES }[op];
  return (z.union([z.object({ ok: z.literal(true), result }), refusal]).safeParse(reply).data ?? null) as Reply<Result<Op>> | null;
}
