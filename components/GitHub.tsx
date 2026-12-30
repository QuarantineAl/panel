'use client';
import { useEffect, useRef, useState } from 'react';
import { checkGitHub, connectGitHub, disconnectGitHub } from '../app/servers/actions.ts';
import type { Connection } from '../lib/github.ts';

const PROBLEMS: Record<string, string> = {
  not_created: 'GitHub did not finish creating the app. Start again.',
  not_installed: 'The app is not installed yet. Install it on your platform repository.',
  many_repositories: 'The app is installed on more than one repository. On GitHub, choose only your platform repository, then check again.',
  wrong_rights: 'The app may do more, or less, than it should. On GitHub, leave only "Actions: read and write", then check again.',
  no_workflow: 'That repository has no change.yml on its main branch. Add it as the guide shows, then check again.',
  github_down: 'GitHub did not answer. Try again in a moment.',
  github_refused: 'GitHub refused. The app may be deleted there: disconnect it here, and connect again.',
  bad_name: 'That is not the name of a GitHub organization.',
  not_allowed: 'You are not a panel admin any more, or your session ended. Reload the page.',
};

type Props = { github: Connection; problem?: string };
export function GitHub({ github, problem: first }: Props) {
  const [organization, setOrganization] = useState('');
  const [problem, setProblem] = useState(first);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [left, setLeft] = useState<string | null>(null); // where to delete the app
  const [form, setForm] = useState<{ action: string; manifest: string } | null>(null);
  const post = useRef<HTMLFormElement>(null);
  // GitHub wants what the app may do as a posted form.
  useEffect(() => { if (form) post.current!.submit(); }, [form]);

  async function run(work: () => Promise<string | null | undefined>) {
    setBusy(true);
    setProblem(undefined);
    try { setProblem((await work()) ?? undefined); } catch { setProblem('github_down'); }
    setBusy(false);
  }
  const connect = () => run(async () => {
    const next = await connectGitHub(organization);
    if ('problem' in next) return next.problem;
    setForm(next);
    return null;
  });
  const disconnect = () => run(async () => {
    const next = await disconnectGitHub();
    if (next.problem) return next.problem;
    setLeft(next.url ?? null);
    setSure(false);
    return null;
  });

  return (
    <section className="add" id="github">
      <h2>GitHub</h2>
      {github.state === 'ready' ? (
        <>
          <p className="sub">Connected to <b>{github.repository}</b>. Components of servers at the level <code>manage</code> can be changed on the map.</p>
          {sure ? (
            <div className="row">
              <button className="btn danger" disabled={busy} onClick={disconnect}>Disconnect</button>
              <button className="btn" autoFocus onClick={() => setSure(false)}>Keep it</button>
            </div>
          ) : <div className="row"><button className="btn" disabled={busy} onClick={() => run(checkGitHub)}>Check the connection</button><button className="btn" onClick={() => setSure(true)}>Disconnect…</button></div>}
        </>
      ) : !github.possible ? (
        <p className="sub">To change components from this page, update the server that runs the panel to platform 1.31.0 or newer.</p>
      ) : github.state === 'created' ? (
        <>
          <p className="sub">The app is created. Install it, on your platform repository only.</p>
          <div className="row">
            <a className="btn main" href={github.installUrl!}>Install it on GitHub</a>
            <button className="btn" disabled={busy} onClick={() => run(checkGitHub)}>I installed it</button>
            <button className="btn quiet" disabled={busy} onClick={disconnect}>Start over</button>
          </div>
        </>
      ) : (
        <>
          <p className="sub">Connect it to turn components on and off from the map. GitHub makes an app that belongs to your organization. It can start your workflows, and can&apos;t change files. You must be an owner of the organization.</p>
          <form className="row" onSubmit={(event) => { event.preventDefault(); void connect(); }}>
            <label className="grow">Your organization on GitHub
              <input className="field" value={organization} onChange={(event) => setOrganization(event.target.value)} placeholder="qualisoft" required autoComplete="off" autoCapitalize="off" spellCheck={false} />
            </label>
            <button className="btn main" disabled={busy || form !== null}>Connect GitHub</button>
          </form>
          <p className="sub"><a href="https://github.com/QuarantineAl/platform/blob/main/docs/site/guides/panel.md#change-components" target="_blank" rel="noreferrer">What to add to your repository first</a></p>
        </>
      )}
      {left && github.state === 'none' && <p className="sub">Disconnected. The app still exists on GitHub: <a href={left}>delete it there</a>.</p>}
      {problem && <p className="why" role="alert">{Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem] : PROBLEMS.github_down}</p>}
      {form && <form ref={post} action={form.action} method="post" hidden><input type="hidden" name="manifest" value={form.manifest} /></form>}
    </section>
  );
}
