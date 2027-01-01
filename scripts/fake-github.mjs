// Pretends to be GitHub: creating the panel's app, installing it, and runs of
// change.yml. `world` says how the next steps go, and what was asked.
import { createVerify, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

export async function startFakeGitHub() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  /** @type {any} */
  const world = {
    owner: 'QualiSoft', repositories: ['QualiSoft/platform'], permissions: { actions: 'write', metadata: 'read' }, installed: true, workflow: true,
    setups: {}, down: false, runs: new Map(), asked: [], fail: null, error: 'ERROR: the check failed', unsaved: false, publicApps: [], stepMs: 0, onDone: null, tokens: new Set(), codes: new Set(['good-code']),
  };
  const app = (header) => {
    const [head, body, signature] = (header ?? '').replace('Bearer ', '').split('.');
    return Boolean(signature) && createVerify('RSA-SHA256').update(`${head}.${body}`).verify(publicKey, signature, 'base64url')
      && JSON.parse(Buffer.from(body, 'base64url').toString()).exp * 1000 > Date.now();
  };
  const NAMES = ['allow', 'write', 'deploy / deploy', 'stop', 'save / save'];

  function start(run) {
    const from = run.jobs.findIndex(({ conclusion }) => conclusion !== 'success');
    let at = from < 0 ? 0 : from;
    Object.assign(run, { status: 'in_progress', conclusion: null });
    run.jobs = run.jobs.map((job, i) => (i < at ? job : { ...job, status: 'queued', conclusion: null }));
    const next = () => {
      const job = run.jobs[at];
      if (run.status === 'completed') return;
      if (!job) { Object.assign(run, { status: 'completed', conclusion: run.jobs.some((j) => j.conclusion === 'failure') ? 'failure' : 'success' }); world.onDone?.(run); return; }
      Object.assign(job, { status: 'in_progress', runner_id: 1, started_at: new Date().toISOString() });
      setTimeout(() => {
        if (run.status === 'completed') return;
        const { action, app } = run.inputs;
        const skipped = (job.step === 'save' && !world.unsaved) || (job.step === 'stop' && !(action === 'off' && ['signoz', 'vpn'].includes(app)));
        const bad = !skipped && world.fail === job.step;
        Object.assign(job, { status: 'completed', conclusion: skipped ? 'skipped' : bad ? 'failure' : 'success' });
        if (bad) { for (const later of run.jobs.slice(at + 1)) Object.assign(later, { status: 'completed', conclusion: 'skipped' }); at = run.jobs.length; } else at += 1;
        next();
      }, world.stepMs);
    };
    if (world.stepMs || world.auto !== false) next();
  }

  const server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const path = request.url;
    // GitHub's own pages: whoever comes creates, and installs, at once.
    const back = (to) => response.writeHead(303, { location: to }).end();
    if (path.startsWith('/organizations/')) {
      const manifest = JSON.parse(new URLSearchParams(text).get('manifest'));
      world.manifest = manifest;
      world.setups[manifest.name.toLowerCase().replaceAll(' ', '-')] = manifest.setup_url;
      world.codes.add('good-code');
      return back(`${manifest.redirect_url}?code=good-code&state=${new URL(path, 'http://x').searchParams.get('state')}`);
    }
    if (/^\/apps\/.+\/installations\/new/.test(path)) return back(`${world.setups[path.split('/')[2]]}?installation_id=5&setup_action=install`);
    const body = text.startsWith('{') ? JSON.parse(text) : undefined;
    const send = (status, data) => response.writeHead(status, { 'content-type': 'application/json' }).end(data === undefined ? '' : JSON.stringify(data));
    world.asked.push(`${request.method} ${path}`);
    if (world.hang) return undefined;
    if (world.down) return send(503, {});
    if (path.startsWith('/apps/')) return world.publicApps.includes(path.split('/')[2]) ? send(200, {}) : send(404, {}); // no token: only public ones
    const code = path.match(/^\/app-manifests\/(.+)\/conversions$/)?.[1];
    if (code) {
      return world.codes.delete(code)
        ? send(201, { id: 77, slug: 'panel-of-qualisoft', pem: privateKey.export({ type: 'pkcs1', format: 'pem' }), owner: { login: world.owner }, webhook_secret: null }) : send(404, {});
    }
    if (path === '/app/installations') return app(request.headers.authorization) ? send(200, world.installed ? [{ id: 5, account: { login: world.owner }, permissions: world.permissions }] : []) : send(401, {});
    if (path === '/app/installations/5/access_tokens') {
      if (!app(request.headers.authorization) || !world.installed) return send(404, {});
      const token = `ghs_${randomBytes(12).toString('hex')}`;
      world.tokens.add(token);
      return send(201, { token });
    }
    if (!world.tokens.has((request.headers.authorization ?? '').replace('Bearer ', ''))) return send(401, {});
    if (path.startsWith('/installation/repositories')) return send(200, { repositories: world.repositories.map((full_name) => ({ full_name })) });
    const rest = path.replace('/repos/QualiSoft/platform/actions', '');
    if (rest === '/workflows/change.yml') return world.workflow ? send(200, {}) : send(404, {});
    if (rest === '/workflows/change.yml/dispatches') {
      if (!world.workflow) return send(404, {});
      const id = 1000 + world.runs.size;
      const run = {
        id, inputs: body.inputs, ref: body.ref, run_attempt: 1, status: 'queued', conclusion: null, html_url: `https://github.example/runs/${id}`, display_title: `${body.inputs.app} (${body.inputs.change_id})`,
        jobs: NAMES.map((name, i) => ({ id: id * 10 + i, step: name.split(' ')[0], name: `change / ${name}`, status: 'queued', conclusion: null, runner_id: null })),
      };
      world.runs.set(String(id), run);
      if (world.auto !== false) start(run);
      return world.loseAnswer ? request.socket.destroy() : send(200, { workflow_run_id: id });
    }
    if (rest.startsWith('/workflows/change.yml/runs')) return send(200, { workflow_runs: [...world.runs.values()] });
    const [, job] = rest.match(/^\/jobs\/(\d+)\/logs$/) ?? [];
    if (job) return response.writeHead(200).end(`\uFEFF2026-12-30T12:00:00.0000000Z ##[group]Run it\n2026-12-30T12:00:01.0000000Z \u001B[31m[quarantine] ${world.error}\u001B[0m\n2026-12-30T12:00:01.0000000Z ##[error]Process completed with exit code 1.\n`);
    const [, id, what] = rest.match(/^\/runs\/(\d+)(\/[a-z-]+)?/) ?? [];
    const run = world.runs.get(id);
    if (!run) return send(404, {});
    if (what === '/jobs') return send(200, { jobs: run.jobs });
    if (what === '/cancel') {
      Object.assign(run, { status: 'completed', conclusion: 'cancelled' });
      for (const one of run.jobs) if (one.status !== 'completed') Object.assign(one, { status: 'completed', conclusion: 'cancelled' });
      return send(202, {});
    }
    if (what === '/rerun-failed-jobs') { run.run_attempt += 1; start(run); return send(201, {}); }
    return send(200, run);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = /** @type {any} */ (server.address());
  return { url: `http://127.0.0.1:${port}`, world, close: () => { server.closeAllConnections(); server.close(); } };
}
