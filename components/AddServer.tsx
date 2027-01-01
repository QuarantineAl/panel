'use client';
import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { addServer } from '../app/servers/actions.ts';
import type { NoServer } from '../lib/secondServer.ts';
import { Command } from './Copy.tsx';
import { whyGitHub } from './why.tsx';

const WHY: Record<NoServer | 'not_allowed', string> = {
  bad_address: 'An address looks like dev.qualisoft.example.',
  name_taken: 'This panel already has a dev server. Remove it first if this one replaces it.',
  address_taken: 'That is the address of another server. Choose another one.',
  no_prod: 'This panel has no prod server yet.',
  not_reachable: 'prod has not answered for a moment, and the new server gets the same release. Try again when it is back.',
  too_old: 'prod must run platform 1.41.0 or newer. Update it first.',
  not_allowed: 'You are not a panel admin any more, or your session ended. Reload the page.',
};

// Only dev can be added here: see lib/secondServer.ts.
type Props = { servers: { environment: string; domain: string; lastSeenAt: string | null }[] };
export function AddServer({ servers }: Props) {
  const prod = servers.find(({ environment }) => environment === 'prod');
  const [typed, setTyped] = useState(prod ? `dev.${prod.domain}` : '');
  const [made, setMade] = useState<{ command: string; code: string } | null>(null);
  const [problem, setProblem] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  // One that was never heard of stopped while it joined, and needs another code.
  const there = servers.some(({ environment, lastSeenAt }) => environment === 'dev' && lastSeenAt !== null);

  async function ask(event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const next = await addServer(typed);
      if ('problem' in next) setProblem(WHY[next.problem]); else setMade(next);
    } catch { setProblem(whyGitHub('panel_silent')); }
    setBusy(false);
  }

  if (!prod) {
    return there ? (
      <section className="add">
        <h2>Add a prod server</h2>
        <p className="sub">A prod server gets a panel of its own, so that nobody reaches it through this one. Set it up like this one, and then join this server there.</p>
      </section>
    ) : null;
  }
  if (there) {
    return made && (
      <section className="add" role="status">
        <h2>dev has joined</h2>
        <p className="sub">You find it on the map now. What is left: GitHub, email and backups.</p>
        <Link className="btn main" href="/?server=dev">Finish setting up dev</Link>
      </section>
    );
  }
  return (
    <section className="add">
      <h2>Add a dev server</h2>
      <p className="sub">To try changes before everyone gets them. You need an empty Ubuntu or Debian server with 4 GB of memory, and the Cloudflare token of your domain.</p>
      {made ? (
        <ol>
          <li><p>On the new server, in a terminal. It asks for your email and the token:</p><Command text={made.command} /></li>
          <li><p>At the end it asks for this code. It works once, for an hour, and is not shown again:</p><Command text={made.code} /></li>
          <li><p>Then the server shows up here by itself. If you lost the code, or an hour was too short:</p>
            <button className="btn" disabled={busy} onClick={() => ask()}>Make a new code</button></li>
        </ol>
      ) : (
        <form className="new" onSubmit={ask}>
          <label>Its address
            <input className="field" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} required /></label>
          <div><button className="btn main" disabled={busy}>Show the command</button></div>
        </form>
      )}
      {problem && <p className="why" role="alert">{problem}</p>}
    </section>
  );
}
