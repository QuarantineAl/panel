'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { newJoinCode, removeServer } from '../app/servers/actions.ts';
import type { Connection } from '../lib/github.ts';
import { AddServer } from './AddServer.tsx';
import { Bar } from './Bar.tsx';
import { Command } from './Copy.tsx';
import { GitHub } from './GitHub.tsx';
import { span } from './time.ts';

type Server = { id: string; environment: string; domain: string; reachable: boolean; lastSeenAt: string | null; access: 'view' | 'people' | 'manage' | null };
const MAY = { view: 'The panel only looks', people: 'The panel may manage people', manage: 'The panel may manage people and components' };
type Props = { github: Connection; problem?: string; servers: Server[]; now: string; panelUrl: string; org: string; logo: string | null; wanted?: string };

export function Servers({ servers, now, panelUrl, org, logo, wanted, github, problem }: Props) {
  const [code, setCode] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, start] = useTransition();
  const router = useRouter();
  // A server that just joined shows up by itself, next to its code.
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) router.refresh(); }, 5_000);
    return () => clearInterval(timer);
  }, [router]);
  const run = (work: () => Promise<void>) => start(async () => {
    setFailed(false);
    try { await work(); } catch { setFailed(true); }
  });

  return (
    <>
      <Bar org={org} logo={logo} here="servers" server={wanted} />
      <main className="page plain">
        <h1>Servers</h1>
        {failed && <div className="notice" role="alert"><span>That did not work. <a href="/servers">Reload the page</a> and try again.</span></div>}
        <ul className="servers">
          {servers.map((server) => (
            <li key={server.id}>
              <span className={`dot ${server.reachable ? '' : 'gone'}`} />
              <span className="grow"><b>{server.environment}</b><small>{server.domain}{server.access && `. ${MAY[server.access]}.`}</small></span>
              <span className="mute">{server.lastSeenAt ? `Last seen ${span(server.lastSeenAt, Date.parse(now))} ago` : 'Not seen yet'}</span>
              {removing === server.id ? (
                <span className="confirm">
                  <span>The panel forgets it. Nothing changes on the server.</span>
                  <button className="btn danger" disabled={busy} onClick={() => run(async () => { await removeServer(server.id); setRemoving(null); })}>Remove {server.environment}</button>
                  <button className="btn" autoFocus onClick={() => setRemoving(null)}>Keep it</button>
                </span>
              ) : <button className="btn" onClick={() => setRemoving(server.id)}>Remove{' '}<span className="vh">{server.environment}</span></button>}
            </li>
          ))}
        </ul>
        <AddServer servers={servers} />
        <section className="add">
          <h2>Join a server that runs the platform already</h2>
          {code ? (
            <ol>
              <li><p>On the server, as root. Only the first time:</p><Command text="quarantine panel install" /></li>
              <li><p>Then join. It asks for the code:</p><Command text={`quarantine panel join ${panelUrl}`} /></li>
              <li><p>The code works once, for 15 minutes. It is not shown again.</p><Command text={code} /></li>
            </ol>
          ) : (
            <>
              <p className="sub">You need to be root on it. It also needs the app <code>panel-agent</code>.</p>
              <button className="btn" disabled={busy} onClick={() => run(async () => setCode(await newJoinCode()))}>Make a join code</button>
            </>
          )}
        </section>
        <GitHub github={github} problem={problem} />
      </main>
    </>
  );
}
