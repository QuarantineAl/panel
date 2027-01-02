'use client';
import { Check, Circle, LoaderCircle, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { changeComponent, repeat, stop } from '../app/components/actions.ts';
import type { ChangeView, ComponentRequest, Step } from '../lib/components.ts';
import { mustTypeForComponent, onlyInGit, SWITCHES, switches, usedBy, type Action, type Data } from '../lib/confirm.ts';
import type { Pending } from '../lib/messages.ts';
import type { NodeView, ServerState } from '../lib/view.ts';
import { Confirm } from './Confirm.tsx';
import { Command } from './Copy.tsx';
import { span } from './time.ts';
import { COMPONENTS, type Job } from './useComponentChange.ts';
import { whyComponent } from './why.tsx';

type Props = { server: ServerState; current: boolean; now: number; c: NodeView; job: Job | null; refresh(): Promise<void>; onSelect(name: string): void };

const PLATFORM: Record<string, ReactNode> = {
  signoz: <>Set <code>observability</code> in the environment&apos;s <code>manifest.yaml</code>.</>,
  vpn: <>Set <code>vpn</code> in the environment&apos;s <code>manifest.yaml</code>.</>,
  runner: <>Set it up with <code>quarantine runner configure</code>.</>,
};
const VERSION = /^([A-Za-z0-9_][A-Za-z0-9._-]{0,127})?$/;
const DONE_MS = 10 * 60_000;
const FAILED_MS = 24 * 3600_000;

const isOn = ({ state }: NodeView) => state !== 'off' && state !== 'unexpected';
const wasSaved = ({ again, action, failedStep }: ChangeView) => again && !(action === 'machine-add' && failedStep === 'write');

// The one before, when this one never got to git and that one is still there.
const stillInGit = ({ standing }: ChangeView, c: NodeView, has: string[]) => (standing && onlyInGit(standing, { ...c, on: isOn(c) }, has) ? standing : null);

// Whether a change that ended is still worth showing.
function matters(change: ChangeView, c: NodeView, now: number, has: string[]): boolean {
  if (change.result === null || stillInGit(change, c, has)) return true;
  const age = now - Date.parse(change.finishedAt ?? change.askedAt);
  if (change.result === 'done') return age < DONE_MS;
  if (change.failedStep === 'stop') return c.state !== 'off';
  if (change.undo && change.failedStep !== 'save') return onlyInGit(change, { ...c, on: isOn(c) }, has);
  return age < FAILED_MS;
}

// Turning one component on or off, its version, and how that goes.
export function ComponentChange(props: Props) {
  const { server, c, now, job } = props;
  const change = job?.change && job.change.app === c.name && matters(job.change, c, now, server.changes) ? job.change : null;
  const fixed = whyFixed(props);
  if (!job || !change) {
    if (fixed) return fixed;
    if (!job) return null;
    if (!job.connected) return <OnALaptop c={c}>To do it here, <a href="/servers#github">connect GitHub</a>.</OnALaptop>;
    if (server.access !== 'manage') return <OnALaptop c={c}>To do it here, on the server as root: <code>quarantine panel access manage</code></OnALaptop>;
  }
  return <Buttons key={`${c.name} ${change?.id}`} {...props} job={job} change={change} fixed={fixed} />;
}

// What is said in place of the buttons of a component that can't be switched
// here. Its settings may still be changed.
function whyFixed({ server, c }: Props): ReactNode {
  if (c.always_on) return <div className="act"><h3>Always on</h3><p>The platform can&apos;t run without it.</p></div>;
  if (Object.hasOwn(PLATFORM, c.name) && (c.lock === 'platform' || !server.operations.includes(COMPONENTS))) return <div className="act"><h3>To change it</h3><p>{PLATFORM[c.name]}</p></div>;
  if (!server.operations.includes(COMPONENTS)) return <OnALaptop c={c} />;
  if (c.lock === 'own' && c.stopped === undefined) {
    return <div className="act"><h3>One of your own apps</h3><p>Its own deploys add it and set its version. To turn it off and on here, this server needs platform 1.42.0 or newer.</p></div>;
  }
  if (c.lock === 'own' && !c.stopped && !isOn(c)) return <div className="act"><h3>One of your own apps</h3><p>It is not in this server&apos;s manifest. Its next deploy turns it on.</p></div>;
  if (c.lock === 'install' && c.state === 'off') {
    return <div className="act"><h3>To turn it on</h3><p>It has to be set up once, on the server as root. Then you can switch it here.</p><Command text="quarantine vpn install" /></div>;
  }
  if (!['', 'own', 'bucket', 'install'].includes(c.lock)) return <OnALaptop c={c}>The panel depends on it, so it can&apos;t be changed from here.</OnALaptop>;
  return null;
}

// The change that keeps others from starting on this server, if any: it still
// runs, or it failed and the next deploy would bring it along.
export function blockedBy(server: ServerState, job: Job | null): { c: NodeView; running: boolean } | null {
  const c = job?.change && server.components.find(({ name }) => name === job.change!.app);
  if (!c) return null;
  const running = job.change!.result === null;
  return running || onlyInGit(job.change!, { ...c, on: isOn(c) }, server.changes) || stillInGit(job.change!, c, server.changes) ? { c, running } : null;
}

// How to do it without the page.
function OnALaptop({ c, children }: { c: NodeView; children?: ReactNode }) {
  // An own app's entry stays, or its next deploy would turn it on again.
  if (c.lock === 'own' || c.stopped) {
    return (
      <div className="act">
        <h3>To turn it {c.stopped ? 'on' : 'off'}</h3><p>Its data is kept.</p><Command text={`quarantine app ${c.stopped ? 'start' : 'stop'} ${c.name}`} />
        <p>This changes <code>manifest.yaml</code>. Commit it, then deploy.</p>
        {children && <p>{children}</p>}
      </div>
    );
  }
  return (
    <div className="act">
      {c.state === 'off'
        ? <><h3>To turn it on</h3><Command text={`quarantine app add ${c.name}`} /></>
        : <><h3>To turn it off</h3><p>Its data is kept.</p><Command text={`quarantine app remove ${c.name}`} />
          <h3>To change its version</h3><Command text={`quarantine app add ${c.name} --version <version>`} /></>}
      <p>This changes <code>manifest.yaml</code>. Commit it, then deploy.</p>
      {children && <p>{children}</p>}
    </div>
  );
}

function Buttons({ server, current, now, c, job, refresh, onSelect, change, fixed }: Omit<Props, 'job'> & { job: Job; change: ChangeView | null; fixed: ReactNode }) {
  const [asking, setAsking] = useState<Action | null>(null);
  const [version, setVersion] = useState('');
  const [data, setData] = useState<Data | undefined>(); // of what is undone
  const [head, setHead] = useState<string | null>(null); // the list someone saw
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { environment: env, id } = server;
  const users = usedBy(c.name, server.components);
  const prod = env === 'prod';
  const typeFor = (action: Action) => mustTypeForComponent(action, c.name, env, users.length > 0);

  async function run(work: () => Promise<{ refused?: string }>) {
    setBusy(true);
    setProblem(null);
    try {
      const { refused } = await work();
      if (refused) setProblem(refused); else setAsking(null);
    } catch { setProblem('unconfirmed'); }
    await refresh();
    setBusy(false);
  }
  const start = (action: Action, wanted: string, typed?: string, about = data) => run(async () => {
    const asked = await changeComponent(id, { action, app: c.name, version: wanted, expect: prod ? head ?? '' : '', ...(about && { data: about }) }, typed);
    return 'refused' in asked ? asked : {};
  });
  const open = (action: Action, wanted = '', about?: Data) => { setAsking(action); setVersion(wanted); setData(about); setHead(null); setProblem(null); };
  // Straight away where nothing has to be read first.
  const begin = (action: Action, wanted = '', about?: Data) => (typeFor(action) === null ? void start(action, wanted, undefined, about) : open(action, wanted, about));
  const standing = change && stillInGit(change, c, server.changes);
  const back = change?.undo ?? standing?.undo;
  const undo = back && <button className="btn" disabled={busy || !current} onClick={() => begin(back.action, back.version, back.data)}>Undo</button>;

  const alert = problem && <p className="why" role="alert">{whyComponent(problem)}</p>;
  const blocked = blockedBy(server, job);
  const theirs = blocked && blocked.c.name !== c.name ? blocked.c : undefined;
  if (change && change.result === null) {
    return <div className="act"><Progress change={change} env={env} now={now} />{alert}
      {change.steps[0]?.state === 'queued' && <button className="btn" disabled={busy} onClick={() => run(() => stop(id))}>Stop it</button>}</div>;
  }
  if (asking) {
    // After a failed deploy the server runs the old version, and git has the new one.
    const same = asking === 'version' && version.trim() === c.version && !(back?.action === 'version' && back.version === version.trim());
    return (
      <div className="act">
        <Confirm type={typeFor(asking)} danger={asking === 'off'} busy={busy} focus={asking !== 'version'}
          waiting={busy || same || (prod && !head) || !VERSION.test(version.trim())}
          action={asking === 'on' ? `Turn on on ${env}` : asking === 'off' ? `Turn off on ${env}` : !switches(asking) ? 'Undo' : 'Change the version'}
          onConfirm={(typed) => start(asking, version.trim(), typed)} onCancel={() => { setAsking(null); setProblem(null); }}>
          {!switches(asking) && <h3>Put the old {asking === 'set' ? 'settings' : 'secret'} of {c.title} back</h3>}
          {asking === 'on' && <><h3>Turn on {c.title}</h3><StartNote c={c} server={server} /></>}
          {asking === 'off' && (
            <><h3>Turn off {c.title}</h3>
              <p>{Object.hasOwn(OFF, c.name) ? OFF[c.name] : 'People can\'t open it any more. Its data, roles and secrets stay, and turning it on again finds them.'}{c.lock === 'own' && ' Its deploys go on, but they don\'t start it.'}</p>
              {users.length > 0 && <p className="warn">{users.map(({ title }) => title).join(', ')} {users.length > 1 ? 'use' : 'uses'} it and will stop working right.</p>}</>
          )}
          {asking === 'version' && (
            <><h3>Change the version of {c.title}</h3>
              <label>Version<input className="field" value={version} onChange={(event) => setVersion(event.target.value)} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
                placeholder={`${c.default_version}, the platform's default`} /></label>
              <p>Empty means the platform&apos;s default, {c.default_version}. It moves forward with platform updates.</p>
              <p className="warn">A new version may change the app&apos;s data for good. Going back to an older one may then not work, so make a backup first.</p></>
          )}
          {prod && <WhatComesAlong server={id} env={env} onHead={setHead} />}
        </Confirm>
        {alert}
      </div>
    );
  }
  return (
    <div className="act">
      {change && <Ended change={change} env={env} now={now} server={server} />}
      {change?.again ? (
        <div className="row">
          <button className="btn main" disabled={busy || !current} onClick={() => run(() => repeat(id))}>Try again</button>
          {undo}
        </div>
      ) : standing ? (
        <><p>The change before it is still in git, but not on {env}. Undo it first.</p><div className="row">{undo}</div></>
      ) : theirs ? (
        <p>{blocked!.running ? <>Another change is running on {env}: </> : <>Another change is in git, but not on {env}. The next deploy would bring it, so try it again or undo it first: </>}
          <button className="chip" onClick={() => onSelect(theirs.name)}>{theirs.title}</button></p>
      ) : fixed ? null : !isOn(c) ? (
        <><StartNote c={c} server={server} />
          {c.lock === 'own' && <p>While it is off, its deploys don&apos;t start it. Turning it on runs its newest version.</p>}
          <div className="row">
            <button className="btn main" disabled={busy || !current} aria-busy={busy} onClick={() => begin('on', c.lock === 'own' ? c.version : '')}>{busy ? 'Starting…' : prod ? 'Turn on…' : 'Turn on'}</button>
            {c.state === 'unexpected' && SWITCHES.includes(c.name) && <button className="btn" disabled={busy || !current} onClick={() => begin('off')}>{typeFor('off') === null ? 'Stop it' : 'Stop it…'}</button>}
          </div></>
      ) : (
        <div className="row">
          {c.default_version && <button className="btn" disabled={busy || !current} onClick={() => open('version', c.version)}>Change version…</button>}
          {c.lock !== 'bucket' && <button className="btn" disabled={busy || !current} onClick={() => open('off')}>Turn off…</button>}
        </div>
      )}
      {undo && !standing && !wasSaved(change!) && <div className="row after">{undo}</div>}
      {!fixed && !change && isOn(c) && c.lock === 'bucket' && <p className="after">It can&apos;t be turned off while an app keeps files in it.</p>}
      {alert}
    </div>
  );
}

const OFF: Record<string, string> = {
  signoz: 'No logs and traces are kept while it is off, and its alerts are silent. What it has stays, and turning it on again finds it.',
  vpn: 'Nobody gets in through it any more, you included if you use it now. Everyone\'s profile stays, and works again once it is on.',
};

export const memory = (mb: number) => `about ${mb < 1000 ? `${mb} MB` : `${mb / 1000} GB`}`;
const LITTLE = 2e9; // SigNoz needs 1.2 GB, and the rest must still fit
function StartNote({ c, server }: { c: NodeView; server: ServerState }) {
  if (c.name !== 'signoz') return <>{c.memory > 0 && <p>It needs {memory(c.memory)} of memory.</p>}{c.start_note && <p className="warn">{c.start_note}</p>}</>;
  const free = server.host?.memory_available ?? LITTLE;
  return (
    <>
      <p>It needs {memory(c.memory || 1200)} of memory.</p>
      {free < LITTLE && <p className="warn">{server.environment} has only {(free / 1e9).toFixed(1)} GB free. Other apps may get slow or stop.</p>}
    </>
  );
}

// Only read, never guessed: without the list nothing can start.
export function WhatComesAlong({ server, env, onHead }: { server: string; env: string; onHead(head: string): void }) {
  const [list, setList] = useState<Pending | { refused: string } | null>(null);
  const tell = useRef(onHead);
  useEffect(() => {
    let stopped = false;
    void (async () => {
      let answer: Pending | { refused: string } = { refused: 'no_answer' };
      try {
        const reply = await fetch(`/api/pending?server=${server}`, { redirect: 'manual', signal: AbortSignal.timeout(40_000) });
        if (reply.ok) answer = await reply.json();
      } catch { /* said below */ }
      if (stopped) return;
      setList(answer);
      if ('head' in answer) tell.current(answer.head);
    })();
    return () => { stopped = true; };
  }, [server]);
  if (!list) return <p role="status">Reading what else is waiting for {env}…</p>;
  if ('refused' in list) return <p className="why" role="alert">What else is waiting for {env} can&apos;t be read, so nothing can start. {whyComponent(list.refused)}</p>;
  if (!list.commits.length) return <p>This deploys {env}. Nothing else is waiting: only this change goes there.</p>;
  return (
    <div>
      <p>This deploys {env}. These are merged and go there with it:</p>
      <ul className="along">{list.commits.map(({ sha, title }) => <li key={sha}><code>{sha.slice(0, 7)}</code> {title}</li>)}</ul>
      {list.more && <p>And older ones.</p>}
    </div>
  );
}

const DOING: Record<Action, [string, string, string]> = {
  on: ['Turning on', 'Turned on', 'Not turned on'],
  off: ['Turning off', 'Turned off', 'Not turned off'],
  version: ['Changing the version', 'Version changed', 'Version not changed'],
  set: ['Changing the settings', 'Settings changed', 'Settings not changed'],
  secret: ['Saving the secret', 'Secret saved', 'Secret not saved'],
  'machine-add': ['Adding the program', 'Program added', 'Program not added'],
  'first-save': ['Saving the files of this server', 'Files saved', 'Files not saved'],
  email: ['Setting up email', 'Email set up', 'Email not set up'],
  'secret-undo': ['Putting the secret back', 'Secret put back', 'Secret not put back'],
};
export const doing = ({ action }: ChangeView) => DOING[action][0];

function stepWords({ name, state }: Step, env: string): string {
  if (state === 'queued' && name !== 'write' && name !== 'save') return `Waiting for ${env}'s runner`;
  const at = { waiting: 0, queued: 0, running: 1, done: 2, failed: 3 }[state];
  return {
    allow: [`Ask ${env}`, `Asking ${env}`, `${env} agrees`, `${env} did not agree`],
    write: ['Save in git', 'Saving in git', 'Saved in git', 'Not saved in git'],
    deploy: ['Deploy', 'Deploying', 'Deployed', 'The deploy failed'],
    stop: ['Stop it', 'Stopping it', 'Stopped', 'Not stopped'],
    save: ['Save new secrets', 'Saving new secrets', 'New secrets saved', 'New secrets not saved'],
  }[name][at];
}
const ICON = { waiting: Circle, queued: LoaderCircle, running: LoaderCircle, done: Check, failed: X };

function Steps({ steps, env, now }: { steps: Step[]; env: string; now: number }) {
  return (
    <ol className="steps">
      {steps.map((step) => {
        // Only a runner is really waited for; GitHub's own machines start at once.
        const Icon = step.state === 'queued' && (step.name === 'write' || step.name === 'save') ? Circle : ICON[step.state];
        return (
          <li key={step.name} data-s={step.state}><Icon className="i" aria-hidden />{stepWords(step, env)}
            {step.startedAt && <span className="mute" aria-hidden="true">{span(step.startedAt, now)}</span>}</li>
        );
      })}
    </ol>
  );
}
const OnGitHub = ({ url }: { url: string | null }) => url && <p><a href={url} target="_blank" rel="noreferrer">See it on GitHub</a></p>;

export function Progress({ change, env, now }: { change: ChangeView; env: string; now: number }) {
  return (
    <>
      <div role="status"><h3>{doing(change)}{change.program && ` ${change.program}`}</h3></div>
      {change.steps.length ? <Steps steps={change.steps} env={env} now={now} /> : <p>{change.silent ? '' : 'Starting it on GitHub…'}</p>}
      {change.silent && <p className="warn">GitHub doesn&apos;t answer right now. The change goes on without this page.</p>}
      <OnGitHub url={change.url} />
    </>
  );
}

// The one line of a log that says why.
export function reason(log: string[]): string | null {
  const said = log.map((line) => line.match(/ERROR: *(.+)$/)?.[1] ?? line.match(/^##\[error\](?!Process completed)(.+)$/)?.[1]).filter((line) => line !== undefined);
  return said.at(-1) ?? null;
}

export function Ended({ change, env, now, server }: { change: ChangeView; env: string; now: number; server: ServerState }) {
  const { result, action, failedStep, log } = change;
  const time = change.finishedAt && <span className="mute"> {span(change.finishedAt, now)} ago</span>;
  if (result === 'done') {
    return (
      <div className="ended">
        <div role="status"><h3>{DOING[action][1]}</h3></div>{time && <p>{time}</p>}
        {action === 'secret' && <p>If the old one leaked, also cancel it where it was made. It stays in git, encrypted.</p>}
        {action === 'on' && !SWITCHES.includes(change.app) && server.components.find(({ name }) => name === change.app)?.lock !== 'own' && <p>If it asks for a sign-in, nobody may open it before you say so. <a href={`/people?server=${server.environment}`}>Choose who</a></p>}
      </div>
    );
  }
  const said = result === 'failed' ? reason(log) : null;
  return (
    <div className="ended">
      <h3>{failedStep === 'save' ? DOING[action][1] : failedStep === 'stop' ? 'Not stopped' : result === 'replaced' ? 'Not deployed yet' : DOING[action][2]}{time}</h3>
      {said ? <p className="why" role="alert">{said}</p> : result !== 'failed' && <p className={result === 'replaced' ? '' : 'why'} role="alert">{whyComponent(result!)}</p>}
      <Steps steps={change.steps} env={env} now={now} />
      {failedStep === 'write' && wasSaved(change) && <p>It may be in git already. Undo it to be sure.</p>}
      {failedStep === 'deploy' && result !== 'replaced' && <p>{env} runs what it ran before, but git has the change. Until {change.undo && 'you undo it or '}it works, the next deploy of {env} will try it again.</p>}
      {failedStep === 'stop' && <p>It is off in git, and still runs on {env}. Try again repeats only that step.</p>}
      {failedStep === 'save' && <p>It works on {env}, but its new passwords are not in git yet. Try again repeats only that.</p>}
      {action === 'machine-add' && failedStep === 'write' && <p>The account is there, but its password is not saved. Try again, or remove it under Programs.</p>}
      {action === 'machine-add' && failedStep === 'allow' && <p>Its account may be there already, without a saved password. Look under Programs, and remove it before you try again.</p>}
      {(failedStep === 'allow' || failedStep === 'write') && !change.again && action !== 'machine-add' && <p>Nothing was changed.</p>}
      {log.length > 0 && <details><summary>Its log, up to the error</summary><pre tabIndex={0}>{log.join('\n')}</pre></details>}
      <OnGitHub url={change.url} />
    </div>
  );
}
