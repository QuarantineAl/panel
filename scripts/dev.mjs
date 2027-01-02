// Everything around the panel, pretended: a login, two servers with real
// agents, and a real Postgres in Docker. Needs `npm run build` first.
//   node scripts/dev.mjs     then open the address it prints
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { connect } from '../lib/db.ts';
import { createJoinCode } from '../lib/servers.ts';
import { container, demoServer, SERVICES } from './demo.mjs';
import { startFakeGitHub } from './fake-github.mjs';
import { startFakeHost } from './fake-host.mjs';
import { open, RECIPIENT } from './fake-age.mjs';
import { demoPeople } from './fake-people.mjs';
import { ACCESS_TOKEN, CLIENT_ID, PROJECT_ID, startFakeLogin } from './fake-login.mjs';

const root = new URL('..', import.meta.url).pathname;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
async function until(works, what) {
  for (let i = 0; i < 150; i++) {
    if (await Promise.resolve().then(works).catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${what} did not start`);
}

const app = join(root, '.next/standalone');
export function prepareBuild() {
  for (const folder of ['.next/static', 'migrations']) cpSync(join(root, folder), join(app, folder), { recursive: true });
}

export async function startDev({ port = 4400 } = {}) {
  const stops = [];
  const stop = async () => { for (const end of stops.reverse()) await end(); };
  try {
    const postgres = docker('run', '--rm', '-d', '-e', 'POSTGRES_PASSWORD=dev', '-p', '127.0.0.1::5432', process.env.POSTGRES_IMAGE ?? 'postgres:17-alpine');
    stops.push(() => docker('stop', '-t', '1', postgres));
    const [, dbPort] = docker('port', postgres, '5432').match(/:(\d+)/);
    // Over TCP: the image's first, private start listens on the socket only.
    await until(() => { docker('exec', postgres, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'); return true; }, 'Postgres');

    const login = await startFakeLogin();
    stops.push(() => login.close());
    const github = await startFakeGitHub();
    stops.push(() => github.close());
    const env = {
      GITHUB_API: github.url, GITHUB_SITE: github.url, PANEL_ENCRYPTION_KEY: 'k'.repeat(32),
      DATABASE_HOST: '127.0.0.1', DATABASE_PORT: dbPort, DATABASE_NAME: 'postgres', DATABASE_USER: 'postgres', DATABASE_PASSWORD: 'dev',
      OIDC_ISSUER: login.issuer, OIDC_CLIENT_ID: CLIENT_ID, OIDC_PROJECT_ID: PROJECT_ID,
      PANEL_URL: `http://localhost:${port}`, PANEL_ORG_TITLE: 'QualiSoft',
    };
    Object.assign(process.env, env); // for connect below
    const db = connect();
    const run = (name, cwd, args, extra) => {
      const child = spawn(process.execPath, args, { cwd, env: { PATH: process.env.PATH, ...extra }, stdio: ['ignore', 'inherit', 'inherit'] });
      const ended = new Promise((resolve) => child.once('exit', resolve));
      const end = async () => { child.kill(); await ended; };
      stops.push(end);
      return end;
    };

    const inner = port + 1;
    run('panel', app, ['server.js'], { ...env, NODE_ENV: 'production', PORT: String(inner), HOSTNAME: '127.0.0.1' });
    await until(async () => (await fetch(`http://127.0.0.1:${inner}/healthz`)).ok, 'the panel');

    // The login proxy: adds the token, like oauth2-proxy.
    const session = { token: await login.token({ exp: Math.floor(Date.now() / 1000) + 12 * 3600 }), broken: false };
    const front = createServer((request, response) => {
      if (session.broken) return response.destroy();
      if (!session.token) return response.writeHead(302, { location: 'http://auth.example.test/' }).end();
      const headers = { ...request.headers, authorization: `Bearer ${session.token}`, 'x-forwarded-access-token': ACCESS_TOKEN };
      request.pipe(httpRequest({ host: '127.0.0.1', port: inner, path: request.url, method: request.method, headers }, (answer) => {
        response.writeHead(answer.statusCode, answer.headers);
        answer.pipe(response);
      }).on('error', () => response.destroy()));
    });
    await new Promise((resolve) => front.listen(port, '127.0.0.1', resolve));
    stops.push(() => { front.closeAllConnections(); front.close(); });

    /** @type {Record<string, any>} */
    const servers = {};
    for (const [name, domain, off, access] of [['prod', 'qualisoft.example', ['booking', 'notify', 'listmonk', 'searxng', 'portainer'], 'view'], ['dev', 'dev.qualisoft.example', ['vpn', 'portainer'], 'manage']]) {
      const folder = mkdtempSync(join(tmpdir(), 'panel-'));
      const report = demoServer(name, domain, off, access);
      const world = Object.assign(demoPeople(), { recipient: RECIPIENT, environment: name });
      const host = await startFakeHost(join(folder, 's'), 'ok', report, world);
      stops.push(() => host.close());
      // As `quarantine panel join` does it. Says what the panel answered.
      const joinPanel = async (code) => {
        const reply = await fetch(`http://127.0.0.1:${inner}/agent/v1/join`, { method: 'POST', body: JSON.stringify({ code, environment: name, domain }) });
        const address = `http://localhost:${inner}`;
        if (reply.ok) writeFileSync(join(folder, 'panels.json'), JSON.stringify([{ ...(await reply.json()), panel: address, url: address }]));
        return reply.status;
      };
      await joinPanel(await createJoinCode(db, { id: 'dev', email: null }, new Date()));
      const startAgent = () => run('agent', root, ['agent/main.ts'], { PANEL_API_SOCKET: join(folder, 's'), PANELS_FILE: join(folder, 'panels.json') });
      servers[name] = { report, world, joinPanel, startAgent, stopAgent: startAgent(), component: (n) => report.components.find((c) => c.name === n) };
    }
    // What a run that worked changes on its server.
    const undone = new Map();
    github.world.onDone = async ({ inputs, conclusion }) => {
      if (conclusion !== 'success') return;
      if (inputs.action === 'first-save') { servers[inputs.environment].world.setup.git = 'saved'; return; }
      if (inputs.action === 'email') {
        servers[inputs.environment].world.mailPassword = (await open(JSON.parse(inputs.data).sealed)).value;
        servers[inputs.environment].world.setup.email = true;
        return;
      }
      const one = servers[inputs.environment].component(inputs.app);
      servers[inputs.environment].report.changes.push(inputs.change_id);
      if (inputs.action === 'set') {
        for (const [key, value] of Object.entries(JSON.parse(inputs.data).values)) servers[inputs.environment].world.settings[inputs.app].find((s) => s.key === key).value = value;
      } else if (inputs.action === 'secret') {
        const { app, key, value } = await open(JSON.parse(inputs.data).sealed);
        const secret = servers[inputs.environment].world.secrets[app].find((one) => one.key === key);
        undone.set(inputs.change_id, () => { secret.value = secret.before; });
        Object.assign(secret, { before: secret.value, value });
      } else if (inputs.action === 'machine-add') {
        const { name, app, role } = JSON.parse(inputs.data);
        const { world } = servers[inputs.environment];
        world.machines.push({ user_id: world.nextId(), name, locked: false, saved: true, roles: [{ app, role }] });
      } else if (inputs.action === 'secret-undo') undone.get(JSON.parse(inputs.data).change)();
      else if (inputs.action === 'off') Object.assign(one, { wanted: false, stopped: one.lock === 'own', services: [], containers: [] });
      else Object.assign(one, { wanted: true, stopped: false, version: inputs.version, services: SERVICES[one.name], containers: SERVICES[one.name].map((s) => container(s)) });
    };
    return { url: `http://localhost:${port}`, session, login, github: github.world, servers, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  prepareBuild();
  const dev = await startDev();
  dev.servers.prod.component('uptime-kuma').containers[0].health = 'unhealthy';
  dev.servers.dev.component('notify').containers[1].health = 'starting';
  dev.servers.dev.component('listmonk').containers = [];
  dev.github.stepMs = 4_000;
  dev.servers.prod.report.access = 'manage';
  console.log(`open ${dev.url}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => dev.stop().then(() => process.exit(0)));
}
