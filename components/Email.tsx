'use client';
import { useState } from 'react';
import { changeComponent, repeat } from '../app/components/actions.ts';
import { mustTypeForComponent } from '../lib/confirm.ts';
import { mailProblems, mailValues, type Mail } from '../lib/mail.ts';
import { badSecret, seal } from '../lib/seal.ts';
import type { FirstSetup } from '../lib/setup.ts';
import type { ServerState } from '../lib/view.ts';
import { Ended, Progress, WhatComesAlong } from './ComponentChange.tsx';
import { Confirm } from './Confirm.tsx';
import { Field } from './Field.tsx';
import { useChange } from './useChange.ts';
import { whyGitHub } from './why.tsx';

type Props = { server: ServerState; setup: FirstSetup; org: string; now: number; refresh(): Promise<void>; onClose(): void };

// The mail server. Setting it is a change like any other: the server sends a
// test message first, and saves nothing when that fails.
export function Email({ server, setup, org, now, refresh, onClose }: Props) {
  const { id, environment: env } = server;
  const { mail: change } = setup;
  const [mail, setMail] = useState<Mail>({ host: '', port: '587', user: '', from: '', name: org });
  const [password, setPassword] = useState('');
  const [head, setHead] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const prod = env === 'prod';
  const wrong = mailProblems(mail);
  const badPassword = badSecret(password);
  const field = (name: keyof Mail) => ({ value: mail[name], onChange: (value: string) => setMail((old) => ({ ...old, [name]: value })), problem: wrong[name] });

  async function run(work: () => Promise<{ refused?: string }>) {
    setBusy(true);
    setProblem(null);
    try { setProblem((await work()).refused ?? null); } catch { setProblem('unconfirmed'); }
    await refresh();
    setBusy(false);
  }
  const save = (typed: string) => run(async () => {
    const sealed = await seal(setup.recipient, { app: 'zitadel', key: 'SMTP_PASSWORD', environment: env }, password, now).catch(() => null);
    if (!sealed) return { refused: 'not_encrypted' };
    const asked = await changeComponent(id, { action: 'email', app: 'zitadel', version: '', expect: prod ? head ?? '' : '', data: { values: mailValues(mail), sealed } }, typed);
    return 'refused' in asked ? asked : {};
  });

  if (change && change.result === null) return <div className="connect act"><Progress change={change} env={env} now={now} /></div>;
  return (
    <div className="connect">
      {change && change.result !== 'done' && <div className="act">
        <Ended change={change} env={env} now={now} server={server} />
        {change.again && <div className="row"><button className="btn main" disabled={busy} onClick={() => run(() => repeat(id))}>Try again</button></div>}
      </div>}
      <Confirm type={mustTypeForComponent('email', 'zitadel', env, false)} busy={busy} focus={false} action="Test and save"
        waiting={busy || Object.keys(wrong).length > 0 || badPassword !== null || (prod && !head)} onConfirm={save} onCancel={onClose}>
        <p>Your mail provider has these under &quot;SMTP&quot;. The server sends a test message to its admin&apos;s address first, and saves nothing if that fails.</p>
        <div className="fields">
          <Field label="Address of the mail server" placeholder="smtp.example.com" autoFocus {...field('host')} />
          <Field label="Port" narrow inputMode="numeric" {...field('port')} />
          <Field label="Name to sign in" {...field('user')} />
          <Field label="Password" secret value={password} onChange={setPassword} problem={badPassword ?? undefined} />
          <Field label="Sender" placeholder={`noreply@${server.domain}`} type="email" {...field('from')} />
          <Field label="Sender's name" {...field('name')} />
        </div>
        <p className="mute">Your browser encrypts the password. Only {env} can open it.</p>
        {prod && <WhatComesAlong server={id} env={env} onHead={setHead} />}
      </Confirm>
      {problem && <p className="why" role="alert">{whyGitHub(problem === 'not_allowed' ? 'not_manage' : problem)}</p>}
    </div>
  );
}

// Once it is on. It goes to whoever presses it.
export function TestMail({ server }: { server: ServerState }) {
  const { run, busy } = useChange(server.id);
  const [outcome, setOutcome] = useState<string | null>(null);
  return (
    <div className="row">
      <button className="btn" disabled={busy !== null} aria-busy={busy !== null} onClick={async () => {
        setOutcome(null);
        const answer = await run('test', 'smtp.test', {});
        setOutcome(answer.state === 'done' ? 'sent' : answer.code);
      }}>{busy ? 'Sending…' : 'Send me a test message'}</button>
      {outcome === 'sent' ? <span role="status">Sent. Look in your inbox, and in spam.</span>
        : outcome && <p className="why" role="alert">{whyGitHub(outcome === 'not_allowed' ? 'not_manage' : outcome)}</p>}
    </div>
  );
}
