'use client';
import { Check, ExternalLink, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { repeat } from '../app/components/actions.ts';
import { checkGitHub, connectGitHub, disconnectGitHub } from '../app/servers/actions.ts';
import { connectServer, saveFiles } from '../app/setup/actions.ts';
import type { AppForm } from '../lib/github.ts';
import type { FirstSetup } from '../lib/setup.ts';
import type { ServerState } from '../lib/view.ts';
import { Ended, Progress } from './ComponentChange.tsx';
import { useChange } from './useChange.ts';
import { useAppForm } from './useAppForm.tsx';
import { whyGitHub } from './why.tsx';

const ORGANIZATION = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const DOING: Record<string, string> = { app: 'Checking the app', repository: 'Reading the repository', runners: 'Starting the runners' };

// GitHub's own form, filled in.
const newRepository = (owner: string) => `https://github.com/new?${new URLSearchParams({
  ...(owner && { owner }), name: 'platform', visibility: 'private', template_owner: 'QuarantineAl', template_name: 'platform-starter', description: 'Our servers, and what runs on them',
})}`;

type Props = { server: ServerState; setup: FirstSetup; now: number; problem?: string; refresh(): Promise<void> };

// The three steps, and then the first save, which starts by itself. What is
// done comes from the server and GitHub, never from a click.
export function SetupGitHub({ server, setup, now, problem: first, refresh }: Props) {
  const { id, environment: env } = server;
  const { git, job, panel, save, repository } = setup;
  const [typed, setTyped] = useState('');
  const [over, setOver] = useState(false); // creating the app once more
  const [problem, setProblem] = useState(first);
  const [busy, setBusy] = useState(false);
  const { run: ask, busy: asking } = useChange(id);
  const { post, form, sent } = useAppForm();
  // The panel is connected: another server made the repository. This one's
  // files go there too.
  const shared = panel.state === 'ready' ? panel.repository : null;
  const organization = shared ? shared.split('/')[0] : typed.trim();
  const valid = ORGANIZATION.test(organization);
  const connected = git === 'connected' || git === 'saved';
  const installing = git === 'app' && !over;
  const running = job?.name === 'github.connect' && job.state === 'running';
  const waiting = busy || asking !== null || running || sent;

  async function run(work: () => Promise<string | null | undefined>) {
    setBusy(true);
    setProblem(undefined);
    try { setProblem((await work()) ?? undefined); } catch { setProblem('github_down'); }
    await refresh();
    setBusy(false);
  }
  const create = (make: () => Promise<AppForm | { problem: string }>) => run(async () => {
    const next = await make();
    if ('problem' in next) return next.problem;
    post(next);
    return null;
  });
  const check = () => run(async () => {
    const outcome = await ask('check', 'github.connect', {});
    return outcome.state === 'done' ? null : outcome.code === 'not_allowed' ? 'not_manage' : outcome.code;
  });
  const saving = () => run(async () => {
    const asked = await saveFiles(id);
    return 'refused' in asked ? asked.refused : null;
  });
  // Where the panel's app is installed may be what was wrong.
  const again = () => run(async () => {
    const wrong = await checkGitHub();
    if (wrong) return wrong;
    const asked = await saveFiles(id);
    return 'refused' in asked ? asked.refused : null;
  });
  const disconnect = () => run(async () => (await disconnectGitHub()).problem);

  // Once for each time the page is opened. Another open page may be first.
  const begun = useRef(false);
  const ready = connected && panel.state === 'ready' && !save && !running;
  const start = useRef(saving);
  useEffect(() => { start.current = saving; });
  useEffect(() => {
    if (!ready || begun.current) return;
    begun.current = true;
    void start.current();
  }, [ready]);

  // Another open page was first, and its save shows here.
  const shown = problem === 'busy' && save ? undefined : problem ?? setup.appProblem ?? undefined;
  const gone = problem === 'github_refused' && panel.state !== 'none';
  const failed = job?.name === 'github.connect' && job.state === 'failed' && installing && !problem ? job.error : null;
  return (
    <div className="connect">
      {!shared && (git === 'local' || over) ? (
        <div className="who">
          <label>Your organization on GitHub
            <input className="field" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="qualisoft" autoComplete="off" autoCapitalize="off" spellCheck={false} /></label>
          <small>You must be an owner of it. <a href="https://github.com/organizations/plan" target="_blank" rel="noreferrer">Create one</a>, it is free.</small>
        </div>
      ) : null}
      <ol>
        <Step name="Create the repository" done={connected || shared !== null} now={git === 'local' || over}
          action={connected || shared ? null : valid || installing
            ? <a className="btn" href={newRepository(valid ? organization : '')} target="_blank" rel="noreferrer">Create it on GitHub<ExternalLink className="i" aria-hidden /></a>
            : <button className="btn" disabled>Create it on GitHub</button>}>
          {connected ? repository : shared ?? 'It keeps the settings of your servers. GitHub\'s form opens in a new tab, already filled in. Create it there and come back.'}
        </Step>
        <Step name="Connect this server" done={connected} now={!connected}
          action={connected || running ? null : installing ? (
            <>{setup.installUrl && <><a className={`btn ${failed ? '' : 'main'}`} href={setup.installUrl}>Install it on GitHub</a>
              <button className={`btn ${failed ? 'main' : ''}`} disabled={waiting} onClick={check}>{failed ? 'Check again' : 'I installed it'}</button></>}
              <button className="btn quiet" disabled={waiting} onClick={() => { setOver(true); setProblem(undefined); }}>Start over</button></>
          ) : <button className="btn main" disabled={waiting || !valid} onClick={() => create(() => connectServer(id, organization, git === 'app' ? setup.app : ''))}>Connect {env}</button>}>
          {connected ? 'It reads the repository and runs its workflows.'
            : running ? <span role="status" className="doing"><LoaderCircle className="i" aria-hidden />{DOING[job.step] ?? 'Connecting'}…</span>
            : installing ? `The app is created. Install it on ${shared ?? 'your platform repository'} only. GitHub shows what it may do: read the code, and manage runners.`
            : 'GitHub creates an app that belongs to you. With it, this server can read that one repository. It can\'t write to it.'}
          {failed && <span className="why" role="alert">{failed[0].toUpperCase() + failed.slice(1)}.</span>}
        </Step>
        <Step name="Connect the panel" done={panel.state === 'ready'} now={connected}
          action={gone ? <button className="btn" disabled={waiting} onClick={disconnect}>Disconnect it</button>
            : shared || !connected || !panel.possible ? null : panel.state === 'created' ? (
            <><a className="btn main" href={panel.installUrl!}>Install it on GitHub</a>
              <button className="btn" disabled={waiting} onClick={() => run(checkGitHub)}>I installed it</button></>
          ) : <button className="btn main" disabled={waiting} onClick={() => create(() => connectGitHub(repository.split('/')[0]))}>Connect the panel</button>}>
          {panel.state === 'ready' ? 'It starts your workflows, and can\'t change files.'
            : connected && !panel.possible ? 'The panel has no PANEL_ENCRYPTION_KEY, so it can\'t keep its app\'s key safe. Deploy the server it runs on again: that makes one.'
            : panel.state === 'created' && connected ? 'The app is created. Install it on your platform repository only.'
            : 'One more app, so that changes you make here are saved on GitHub.'}
        </Step>
      </ol>
      {shown && <p className="why" role="alert">{whyGitHub(shown)}</p>}
      {save && (
        <div className="act">
          {save.result === null ? <Progress change={save} env={env} now={now} /> : <Ended change={save} env={env} now={now} server={server} />}
        </div>
      )}
      {connected && panel.state === 'ready' && (save ? save.result !== null && save.result !== 'done' : shown) && (
        <div className="row"><button className="btn main" disabled={waiting} onClick={() => (save?.again ? run(async () => (await repeat(id)).refused) : again())}>Try again</button></div>
      )}
      {form}
    </div>
  );
}

function Step({ name, done, now, action, children }: { name: string; done: boolean; now: boolean; action: ReactNode; children: ReactNode }) {
  return (
    <li aria-label={name} className={done ? 'done' : now ? undefined : 'later'}>
      <span className="mark">{done && <Check className="i" aria-hidden />}</span>
      <div className="grow"><b>{name}</b>{done && <span className="vh"> Done.</span>}<small>{children}</small>{action && <div className="row">{action}</div>}</div>
    </li>
  );
}
