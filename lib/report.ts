// What an agent sends: the JSON of `quarantine status --json`. It is data
// from another machine, so nothing in it is trusted: anything not listed here
// is dropped, and long text is cut.
import { z } from 'zod';

// No control characters, and no emoji cut in half: Postgres refuses both.
const text = z.string().transform((value) => value.replace(/\p{Cc}+/gu, ' ').slice(0, 500).toWellFormed());
// The page puts names into commands for people to copy, so they are strict.
const name = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,62}$/);
const size = z.number().nonnegative();

const container = z.object({
  service: text,
  state: text, // Docker's: running, exited, restarting, paused, dead, created
  health: text, // '' without a health check
  exit_code: z.number().int(),
  restart: text,
  started_at: text,
  finished_at: text,
});

const component = z.object({
  name,
  title: text,
  summary: text,
  // Which part of the map it is in. A newer core may know more of them.
  category: z.enum(['entry', 'apps', 'tools', 'shared']).catch('tools'),
  wanted: z.boolean(),
  always_on: z.boolean(),
  version: text,
  // Since platform 1.31.0. Why it can't be changed here; '' when it can.
  // install: the VPN, before someone set it up on the server.
  // Turned off, with its entry still in the manifest. Since platform 1.42.0;
  // without it, this server can't turn an organization's own apps off.
  stopped: z.boolean().optional(),
  lock: z.enum(['', 'always', 'platform', 'own', 'bucket', 'install']).catch('platform'),
  default_version: text.default(''),
  start_note: text.default(''),
  memory: size.default(0), // about how many MB it uses, since platform 1.40.0; 0: unknown
  settings: z.boolean().default(false), // it declares some, since platform 1.35.0
  url: z.union([z.literal(''), z.url({ protocol: /^https$/, hostname: z.regexes.domain }).max(500)]),
  needs: z.array(name).max(50),
  services: z.array(text).max(50).default([]), // what should run
  interface_up: z.boolean().nullable(), // the VPN only
  containers: z.array(container).max(50),
});

export const reportSchema = z.object({
  schema: z.literal(1),
  environment: text,
  domain: text,
  core_version: text,
  org_commit: text,
  access: z.enum(['view', 'people', 'manage']).catch('view'),
  operations: z.array(text).max(200).catch(['status']), // what this server can do for a panel
  changes: z.array(z.uuid()).max(200).catch([]), // the panel's changes it has, since platform 1.34.0
  host: z.object({ memory_total: size, memory_available: size, disk_total: size, disk_available: size }),
  components: z.array(component).max(200),
});

export type Report = z.infer<typeof reportSchema>;
export type Component = Report['components'][number];
export type Container = Component['containers'][number];

// Sent instead when the server could not tell its status.
export const isUnavailable = (body: unknown): boolean =>
  z.object({ schema: z.literal(1), error: z.literal('status_unavailable') }).safeParse(body).success;
