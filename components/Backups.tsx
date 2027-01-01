'use client';
import { LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { seal } from '../lib/seal.ts';
import type { FirstSetup } from '../lib/setup.ts';
import { sftpProblems, storageAddress, type Storage } from '../lib/storage.ts';
import type { ServerState } from '../lib/view.ts';
import { Command } from './Copy.tsx';
import { Field } from './Field.tsx';
import { useChange } from './useChange.ts';
import { whyGitHub } from './why.tsx';

type Props = { server: ServerState; setup: FirstSetup; now: number; refresh(): Promise<void>; onClose(): void };
const DOING: Record<string, string> = { storage: 'Trying the storage', backup: 'Making the first backup. It may take a while, and goes on without this page' };
const JOB = 'backup.set';
const sentence = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`;

// An SFTP storage that doesn't know this server yet. Until a first backup was
// made the server can't tell, but a job that came as far as the backup can.
export const waitsForKey = ({ backup, job }: FirstSetup): boolean => backup.state === 'waiting' && !(job?.name === 'backup.set' && job.step === 'backup');

// Where the backups go. The address can hold a password, so it is encrypted
// here, for the server. It goes straight there, not through git.
export function Backups({ server, setup, now, refresh, onClose }: Props) {
  const { id, environment: env } = server;
  const { backup, job } = setup;
  const { run, busy } = useChange(id);
  const [kind, setKind] = useState<Storage['kind']>('rest');
  const [typed, setTyped] = useState({ address: '', user: '', password: '', folder: '' });
  const [other, setOther] = useState(false); // another storage than the one from before
  const [asked, setAsked] = useState(false); // the storage was tried again from here
  const [problem, setProblem] = useState<string | null>(null);
  const running = job?.name === JOB && job.state === 'running';
  const waiting = busy !== null || running;
  const address = storageAddress({ kind, ...typed });
  const sftp = sftpProblems(typed);
  const field = (name: keyof typeof typed) => ({ value: typed[name], onChange: (value: string) => setTyped((old) => ({ ...old, [name]: value })) });

  async function start(again: boolean) {
    setProblem(null);
    const sealed = again ? undefined : await seal(setup.recipient, { app: 'backup', key: 'BACKUP_REPOSITORY', environment: env }, address!, now).catch(() => null);
    if (sealed === null) { setProblem('not_encrypted'); return; }
    const outcome = await run('backup', JOB, sealed ? { sealed } : {}, { after: refresh });
    setAsked(again);
    if (outcome.state === 'done') setOther(false); else setProblem(outcome.code);
  }

  const failed = job?.name === JOB && job.state === 'failed' && !waiting && !problem ? job.error : null;
  const alert = (problem || failed) && <p className="why" role="alert">{problem ? whyGitHub(problem === 'not_allowed' ? 'not_manage' : problem) : sentence(failed!)}</p>;
  if (running) return <div className="connect"><p role="status" className="doing"><LoaderCircle className="i" aria-hidden />{DOING[job.step] ?? 'Starting'}…</p></div>;
  if (backup.state !== 'off' && !other) {
    const shut = waitsForKey(setup);
    return (
      <div className="connect">
        {shut ? (
          <><p>The storage must let this server in first. Add this line there, to <code>~/.ssh/authorized_keys</code> of the user you named:</p>
            <Command text={backup.public_key} />
            {asked && !waiting && !alert && <p className="why" role="alert">The storage still doesn&apos;t let this server in, or can&apos;t be reached.</p>}</>
        ) : <p>The storage works. The first backup is still to come.</p>}
        {alert}
        <div className="row">
          <button className="btn main" disabled={waiting} aria-busy={waiting} onClick={() => start(true)}>{shut ? 'I added it' : 'Try again'}</button>
          <button className="btn quiet" disabled={waiting} onClick={() => setOther(true)}>Use another storage</button>
        </div>
      </div>
    );
  }
  return (
    <form className="connect" onSubmit={(event) => { event.preventDefault(); if (address && !waiting) void start(false); }}>
      <p>Choose a storage on another machine. Everything is encrypted before it leaves {env}.</p>
      <div className="fields">
        <label className="wide">Kind of storage
          <select className="field" value={kind} onChange={(event) => setKind(event.target.value as Storage['kind'])}>
            <option value="rest">A backup server (restic REST)</option>
            <option value="sftp">Any computer with SSH (SFTP)</option>
          </select></label>
        {kind === 'rest' ? (
          <><Field key="url" label="Address" wide placeholder="https://backup.example.com:8000/prod" autoFocus {...field('address')} problem={storageAddress({ kind, address: typed.address, user: '', password: '' }) ? undefined : 'Write an address that begins with https:// or http://.'} />
            <Field key="name" label="Name, if it asks for one" {...field('user')} />
            <Field key="password" label="Password" secret {...field('password')} problem={typed.user ? undefined : 'It needs the name too.'} /></>
        ) : (
          <><Field key="host" label="Address" placeholder="backup.example.com" autoFocus {...field('address')} problem={sftp.address} />
            <Field key="user" label="User" placeholder="backup" {...field('user')} problem={sftp.user} />
            <Field key="folder" label="Folder" wide placeholder="/srv/backups/prod" {...field('folder')} problem={sftp.folder} /></>
        )}
      </div>
      {kind === 'rest' && typed.password && /^(rest:)?http:/.test(typed.address.trim()) && <p className="warn">Over http, the name and password can be read on the way. Use https, unless it is a private network.</p>}
      <p className="mute">Your browser encrypts the address and password. Only {env} can open them.</p>
      {alert}
      <div className="row">
        <button className="btn main" disabled={!address || waiting} aria-busy={waiting}>{waiting ? 'Working…' : 'Start backups'}</button>
        <button className="btn" type="button" disabled={waiting} onClick={() => (other ? setOther(false) : onClose())}>Cancel</button>
      </div>
    </form>
  );
}
