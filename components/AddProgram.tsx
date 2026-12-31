'use client';
import { useState } from 'react';
import { changeComponent, repeat, stop } from '../app/components/actions.ts';
import { mustTypeForComponent } from '../lib/confirm.ts';
import type { MachinesView } from '../lib/machines.ts';
import { MACHINE_NAME, type App } from '../lib/messages.ts';
import type { ServerState } from '../lib/view.ts';
import { blockedBy, Ended, Progress, WhatComesAlong } from './ComponentChange.tsx';
import { Confirm } from './Confirm.tsx';
import { Head } from './Person.tsx';
import type { Job } from './useComponentChange.ts';
import { whyComponent } from './why.tsx';

const ELSEWHERE = 'zitadel';
// What the app that uses it gets, as `quarantine machine onboard` names them.
export function keysOf(name: string): [string, string] {
  const key = name.toUpperCase().replace(/-/g, '_');
  return [`MACHINE_CLIENT_ID_${key}`, `MACHINE_CLIENT_SECRET_${key}`];
}

type Props = { server: ServerState; view: MachinesView | null; apps: App[] | null; job: Job | null; now: number; refresh(): Promise<void>; onClose(): void };

// The form for a new one, and how that goes.
export function AddProgram({ server, view, apps, job, now, refresh, onClose }: Props) {
  const { environment: env } = server;
  const prod = env === 'prod';
  const [name, setName] = useState('');
  const [user, setUser] = useState('');
  const [role, setRole] = useState(''); // "app role"
  const [head, setHead] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [mine, setMine] = useState<string | null>(null); // the one asked for here

  const change = job?.change?.action === 'machine-add' && (job.change.result === null || job.change.id === mine) ? job.change : null;
  const blocked = blockedBy(server, job);
  const title = <Head title={change ? change.program! : `Add a program to ${env}`} onClose={onClose} />;
  const alert = problem && <p className="why" role="alert">{whyComponent(problem)}</p>;

  async function act(work: () => Promise<{ refused?: string } | { id: string }>) {
    setBusy(true);
    setProblem(null);
    try {
      const got = await work();
      if ('id' in got) setMine(got.id); else if (got.refused) setProblem(got.refused);
    } catch { setProblem('unconfirmed'); }
    await refresh();
    setBusy(false);
  }

  if (change) {
    if (change.result === null) {
      return <div className="insp">{title}<div className="act"><Progress change={change} env={env} now={now} />{alert}
        {change.steps[0]?.state === 'queued' && <button className="btn" disabled={busy} onClick={() => act(() => stop(server.id))}>Stop it</button>}</div></div>;
    }
    return (
      <div className="insp">{title}
        <div className="act">
          <Ended change={change} env={env} now={now} server={server} />{alert}
          <div className="row">
            {change.again && <button className="btn main" disabled={busy} onClick={() => act(() => { setMine(change.id); return repeat(server.id); })}>Try again</button>}
            <button className="btn" disabled={busy} onClick={() => setMine(null)}>Back to the form</button>
          </div>
        </div>
      </div>
    );
  }
  if (!job || !view) return <div className="insp">{title}<p className="about">Reading what is there…</p></div>;
  if (!job.connected) return <div className="insp">{title}<p className="about">Its password is saved in git, encrypted. For that, <a href="/servers#github">connect GitHub</a> first.</p></div>;
  if (!apps?.length) return <div className="insp">{title}<p className="about">{apps ? 'No app here has a role to give.' : 'The apps\' roles could not be read. Reload the page to try again.'}</p></div>;

  const wrong = name === '' ? null : !MACHINE_NAME.test(name) ? 'Small letters, digits and hyphens, and a letter first.'
    : view.machines.some((one) => one.name === name) ? 'There is one with this name already.' : null;
  const titleOf = (app: string) => server.components.find((one) => one.name === app)?.title ?? app;
  const [roleApp, roleKey] = role.split(' ');
  const typing = mustTypeForComponent('machine-add', user, env, false);
  return (
    <div className="insp">
      {title}
      <div className="act">
        <Confirm type={typing} focus={false} busy={busy} action={`Add to ${env}`}
          waiting={busy || blocked !== null || name === '' || wrong !== null || !user || !role || (prod && !head)}
          onCancel={onClose} onConfirm={(typed) => act(() => changeComponent(server.id, { action: 'machine-add', app: user, version: '', expect: prod ? head ?? '' : '', data: { name, app: roleApp, role: roleKey } }, typed))}>
          <label>Name<input className="field" value={name} onChange={(event) => setName(event.target.value.trim())} maxLength={63} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="report-bot" aria-invalid={wrong !== null} aria-describedby="program-name" /></label>
          <p id="program-name" className={wrong ? 'why' : ''}>{wrong ?? 'It signs in with this.'}</p>
          <label>What it may do
            <select className="field" value={role} onChange={(event) => setRole(event.target.value)}>
              <option value="" disabled>Choose a role</option>
              {apps.map((app) => <optgroup key={app.app} label={app.title}>{app.roles.map(({ key, title: words }) => <option key={key} value={`${app.app} ${key}`}>{words}</option>)}</optgroup>)}
            </select></label>
          <label>Who uses it
            <select className="field" value={user} onChange={(event) => setUser(event.target.value)}>
              <option value="" disabled>Choose an app</option>
              {view.users.map((app) => <option key={app} value={app}>{titleOf(app)}</option>)}
              <option value={ELSEWHERE}>A program somewhere else</option>
            </select></label>
          {user === ELSEWHERE ? <p>The page can&apos;t show you the password. After this, a command on {env} prints it.</p>
            : user && <p>{titleOf(user)} gets the password, and restarts.</p>}
          {blocked && <p className="warn">{blocked.running ? `Another change is running on ${env}. Wait for its end.` : `A change of ${blocked.c.title} is in git, but not on ${env}. Undo it or try it again on the map first.`}</p>}
          {prod && <WhatComesAlong server={server.id} env={env} onHead={setHead} />}
        </Confirm>
        {alert}
      </div>
    </div>
  );
}
