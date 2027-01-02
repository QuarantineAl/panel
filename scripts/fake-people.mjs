// The people on a pretended server, and its rules: the same operations and
// codes as `quarantine panel api`, on a list in memory.
const APPS = [
  { app: 'billing', title: 'Billing', open: false, note: '', roles: [{ key: 'billing:access', title: 'Use Billing' }, { key: 'billing:admin', title: 'Administrator' }] },
  { app: 'portal', title: 'Client portal', open: true, note: '', roles: [{ key: 'portal:staff', title: 'Staff' }] },
  { app: 'panel', title: 'Panel', open: false, note: '', roles: [{ key: 'panel:admin', title: 'Administrator' }] },
  { app: 'vpn', title: 'VPN', open: false, note: 'Taking the role away does not remove devices already set up. Do that in the VPN\'s own page.', roles: [{ key: 'vpn:access', title: 'Connect' }] },
];
export const OPERATIONS = ['status', 'deploy.pending', 'settings.get', 'setup.get', 'github.create', 'github.connect', 'smtp.test', 'backup.set', 'app.restart', 'people.list', 'people.apps', 'signup.get', 'person.add', 'person.invite', 'person.grant', 'person.revoke', 'person.remove', 'signup.set', 'machine.list', 'machine.grant', 'machine.revoke', 'machine.remove'];

const PENDING = {
  base: '1'.repeat(40), head: '2'.repeat(40), more: false,
  commits: [{ sha: '2'.repeat(40), title: 'Run billing 3.4.0 on prod (#214)' }, { sha: '3'.repeat(40), title: 'Send the backup alerts to Telegram (#212)' }],
};
const demoSecrets = () => ({
  billing: [
    { key: 'BILLING_PAYMENT_KEY', title: 'Payment key', help: 'From your payment provider, under Developers.', value: 'old' },
    { key: 'BILLING_MAIL_PASSWORD', title: 'Mail password', help: '', value: '' },
  ],
});
const setting = (key, title, type, over = {}) => ({ key, title, help: '', type, default: '', min: '', max: '', options: [], restarts: false, value: null, ...over });
const demoSettings = () => ({
  postgres: [
    setting('POSTGRES_MAX_CONNECTIONS', 'Connections, all apps together', 'number', { default: '100', min: '50', max: '1000', restarts: true, value: '150', help: 'Each one needs some memory, so raise the memory limit too.' }),
    setting('POSTGRES_APP_STATEMENT_TIMEOUT', 'Longest time for one query', 'choice', { default: '30s', options: [{ value: '30s', title: '30 seconds' }, { value: '5min', title: '5 minutes' }, { value: '0', title: 'No limit' }], help: 'After this it is stopped, so that it can\'t slow down the other apps.' }),
    setting('POSTGRES_MEM_LIMIT', 'Memory limit', 'size', { default: '1GB', min: '512MB', max: '256GB', restarts: true, help: 'Above this it is stopped and starts again.' }),
  ],
  signoz: [setting('traefik_logs', 'Keep a line for every web request', 'switch', { default: 'false', help: 'Who opened which address, and when.' })],
  billing: [setting('BILLING_FOOTER', 'Line at the end of each invoice', 'text', { help: 'For example your bank details.' })],
});
const demoMachines = () => [
  { user_id: '901', name: 'invoice-export', locked: false, saved: true, roles: [{ app: 'billing', role: 'billing:access' }] },
  { user_id: '902', name: 'old-import', locked: false, saved: false, roles: [] },
  { user_id: '903', name: 'quarantine-provisioner', locked: true, saved: false, roles: [] },
];
const demoSetup = () => ({ fresh: false, git: 'saved', app: '', repository: 'QualiSoft/platform', email: true, backup: { state: 'on', last: '2026-12-31T02:00:00Z', public_key: '' }, job: null });
export function demoPeople() {
  let id = 0;
  const person = (name, email, over = {}) => ({
    user_id: String(++id), email, email_verified: true, name, state: 'active', team: true, zitadel_admin: false, shared_email: false, roles: [], ...over,
  });
  const role = (app, key) => ({ app, role: `${app}:${key}` });
  const people = [
    person('Alice Moreau', 'alice@qualisoft.example', { roles: [role('panel', 'admin'), role('billing', 'admin')] }),
    person('Zitadel Admin', 'admin@qualisoft.example', { zitadel_admin: true }),
    person('Ben Okafor', 'ben@qualisoft.example', { roles: [role('billing', 'access'), role('vpn', 'access')] }),
    person('Chloé D\'Amico', 'chloe@qualisoft.example', { roles: [role('portal', 'staff')] }),
    person('Dario Conti', 'dario@qualisoft.example', { state: 'initial', email_verified: false }),
    person('Emma Lind', 'shared@qualisoft.example', { shared_email: true }),
    person('E. Lind', 'shared@qualisoft.example', { shared_email: true }),
    person('Farid Haddad', 'farid@client.example', { team: false }),
    person('Greta Olsen', 'greta@client.example', { team: false, roles: [role('billing', 'access')] }),
  ];
  return { people, apps: structuredClone(APPS), signup: { open: true, switchable: true }, mail: true, delay: 0, environment: '', stepMs: 300, refuse: '', setup: demoSetup(), pending: PENDING, settings: demoSettings(), secrets: demoSecrets(), recipient: '', notLoaded: false, machines: demoMachines(), done: new Map(), asked: [], nextId: () => String(++id) };
}

const ok = (result = {}) => ({ ok: true, result });
const no = (code) => ({ ok: false, code, error: 'refused' });

export async function answerPeople(world, access, request) {
  const { op, id, args } = request;
  world.asked.push(request);
  if (op === 'people.list') {
    const found = world.people.filter((p) => p.team === (args.group === 'team') && `${p.name}\n${p.email}`.toLowerCase().includes(args.search.toLowerCase()))
      .sort((a, b) => (a.email < b.email ? -1 : 1));
    return ok({ total: found.length, people: found.slice(args.offset, args.offset + args.limit) });
  }
  if (op === 'people.apps') return ok({ apps: world.apps });
  if (op === 'signup.get') return ok(world.signup);
  if (op === 'machine.list') return ok({ machines: world.machines, users: ['billing', 'portal'] });
  if (op === 'settings.get') return ok({ settings: world.settings[args.app] ?? [], secrets: (world.secrets[args.app] ?? []).map(({ value, ...one }) => ({ ...one, set: value !== '' })), recipient: world.recipient, problem: world.notLoaded ? 'not_loaded' : '' });
  if (op === 'setup.get') return ok({ recipient: world.recipient, ...world.setup });
  if (op === 'deploy.pending') return world.pending ? ok(world.pending) : no('internal');
  if (access === 'view') return no('not_allowed');
  // Each change once: the same id gets the same reply.
  if (!world.done.has(id)) {
    world.done.set(id, (async () => {
      await new Promise((resolve) => setTimeout(resolve, world.delay));
      return change(world, op, args);
    })());
  }
  return world.done.get(id);
}

// The steps of connecting, one each `stepMs`. `refuse` stops it at the second.
function connectGitHub(world) {
  const { setup } = world;
  setup.job = { name: 'github.connect', state: 'running', step: 'app', error: '' };
  const later = (work, steps) => setTimeout(work, steps * world.stepMs);
  later(() => { setup.job = { ...setup.job, step: 'repository', ...(world.refuse && { state: 'failed', error: world.refuse }) }; }, 1);
  if (world.refuse) return;
  later(() => { setup.job = { ...setup.job, step: 'runners' }; }, 2);
  later(() => { Object.assign(setup, { git: 'connected', repository: 'QualiSoft/platform', job: { ...setup.job, state: 'done', step: '' } }); }, 3);
}

// The storage is tried, then the first backup. `refuse` stops the first. An
// SFTP one lets the server in at the second try.
async function setBackup(world, { sealed }) {
  const { setup } = world;
  if (setup.backup.last) return no('already_on');
  // Loaded here: scripts/smoke.sh runs this file without any packages.
  const address = sealed ? (await (await import('./fake-age.mjs')).open(sealed)).value : world.storage;
  if (!address) return no('no_storage');
  world.storage = address;
  setup.job = { name: 'backup.set', state: 'running', step: 'storage', error: '' };
  const later = (work, steps) => setTimeout(work, steps * world.stepMs);
  later(() => {
    if (world.refuse) setup.job = { ...setup.job, state: 'failed', error: world.refuse };
    else if (address.startsWith('sftp:') && sealed) Object.assign(setup, { backup: { state: 'waiting', last: '', public_key: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemo quarantine-backup' }, job: { ...setup.job, state: 'done', step: '' } });
    else {
      Object.assign(setup, { backup: { state: 'on', last: '', public_key: '' }, job: { ...setup.job, step: 'backup' } });
      later(() => { Object.assign(setup, { backup: { state: 'on', last: new Date().toISOString(), public_key: '' }, job: { ...setup.job, state: 'done', step: '' } }); }, 1);
    }
  }, 1);
  return ok({ job: 'backup.set' });
}

function change(world, op, args) {
  if (op === 'backup.set') return setBackup(world, args);
  if (op === 'app.restart') { (world.restarted ??= []).push(args.app); return ok(); }
  if (op === 'smtp.test') return world.setup.email ? ok() : no('no_mail_server');
  if (op === 'github.create') {
    if (args.organization !== 'QualiSoft') return no('github_owner');
    Object.assign(world.setup, { git: 'app', app: `server-${world.environment}-of-qualisoft` });
    return ok({ slug: world.setup.app });
  }
  if (op === 'github.connect') {
    if (world.setup.git !== 'app') return no('already_connected');
    connectGitHub(world);
    return ok({ job: 'github.connect' });
  }
  if (op === 'signup.set') {
    if (!world.signup.switchable) return no('not_switchable');
    world.signup.open = args.open;
    return ok(world.signup);
  }
  const known = ({ app, role }) => world.apps.some((a) => a.app === app && a.roles.some((r) => r.key === role));
  if (op.startsWith('machine.')) {
    const machine = world.machines.find((m) => m.user_id === args.user_id && m.name === args.name);
    if (!machine) return no('changed');
    if (machine.locked) return no('locked');
    if (op === 'machine.remove') { world.machines = world.machines.filter((m) => m !== machine); return ok(); }
    if (!known(args)) return no('unknown_role');
    machine.roles = machine.roles.filter((r) => r.role !== args.role);
    if (op === 'machine.grant') machine.roles.push({ app: args.app, role: args.role });
    return ok();
  }
  if (op === 'person.add') {
    if (args.roles.some(({ role }) => role === 'panel:admin')) return no('panel_admin');
    if (world.people.some((p) => p.email === args.email)) return no('exists');
    if (!args.roles.every(known)) return no('unknown_role');
    const user_id = world.nextId();
    world.people.push({ user_id, email: args.email, email_verified: false, name: `${args.given_name} ${args.family_name}`, state: 'initial', team: true, zitadel_admin: false, shared_email: false, roles: args.roles });
    return ok({ user_id, email_sent: world.mail, roles_failed: [] });
  }
  const person = world.people.find((p) => p.user_id === args.user_id);
  if (!person || person.email !== args.email) return no('changed');
  if (person.shared_email) return no('shared_email');
  const { app, role } = args;
  if (op === 'person.grant' || op === 'person.revoke') {
    if (role === 'panel:admin') return no('panel_admin');
    if (!known({ app, role })) return no('unknown_role');
    person.roles = person.roles.filter((r) => r.role !== role);
    if (op === 'person.grant') person.roles.push({ app, role });
    return ok();
  }
  if (person.zitadel_admin) return no('zitadel_admin');
  if (op === 'person.invite') return !world.mail ? no('email_failed') : person.state === 'initial' ? ok() : no('has_password');
  if (!person.team) return no('customer');
  if (person.roles.some((r) => r.role === 'panel:admin')) return no('panel_admin');
  world.people = world.people.filter((p) => p !== person);
  return ok();
}
