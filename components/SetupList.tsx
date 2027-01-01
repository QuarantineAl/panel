'use client';
import { Check, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { FirstSetup } from '../lib/setup.ts';
import type { ServerState } from '../lib/view.ts';
import { Command } from './Copy.tsx';
import { SetupGitHub } from './SetupGitHub.tsx';

const GUIDE = 'https://github.com/QuarantineAl/platform/blob/main/docs/site/';

// What is left to do on a server made with `quarantine setup`.
// `problem`: GitHub sent the person back with it.
export function SetupList({ server, servers, org, now, problem }: { server: ServerState; servers: number; org: string; now: number; problem?: string }) {
  const { setup, refresh } = useSetup(server);
  const [connecting, setConnecting] = useState(problem !== undefined);
  if (!setup) return null;
  const saved = setup.git === 'saved';
  const able = server.operations.includes('github.create');
  const may = able && server.access === 'manage';
  const open = may && !saved && (connecting || setup.git !== 'local');
  return (
    <section className="setup" aria-labelledby="setup">
      <h2 id="setup">Finish setting up {org}</h2>
      <ol>
        <Row name="Server" done>{server.domain}</Row>
        <Row name="GitHub" done={saved} guide={able ? undefined : 'cli/setup.md#after-setup'} onOpen={may && !open ? () => setConnecting(true) : undefined}
          below={open && <SetupGitHub server={server} setup={setup} now={now} problem={problem} refresh={refresh} />}>
          {saved ? setup.repository : <>This server has the only copy of its settings. On GitHub they are safe, and a merge deploys.
            {able && !may && <> To connect it from here, on the server as root: <code>quarantine panel access manage</code></>}</>}
        </Row>
        <Row name="Email" done={setup.email} guide="guides/organizations/start.md#7-set-up-email-in-zitadel">{setup.email ? 'Invitations are sent.' : 'Without it nobody gets an invitation.'}</Row>
        <Row name="Backups" done={setup.backup.state === 'on' && setup.backup.last !== ''} guide="guides/backups.md">
          {setup.backup.state === 'off' ? 'Your data is only on this server.' : setup.backup.last ? 'They run every night.' : 'Set up. The first one is still to come.'}
        </Row>
        <Row name="Second server" done={servers > 1} href="/servers">{servers > 1 ? `${servers} servers.` : 'To try changes before everyone gets them.'}</Row>
      </ol>
      {server.access === 'manage' && (
        <div className="may">
          <p>This panel may change everything on {server.environment}, so that you can set it up from here. When you are done, you can let it only look:</p>
          <Command text="sudo quarantine panel access view" />
        </div>
      )}
    </section>
  );
}

type RowProps = { name: string; done?: boolean; guide?: string; href?: string; onOpen?(): void; below?: ReactNode; children: ReactNode };
function Row({ name, done = false, guide, href, onOpen, below, children }: RowProps) {
  return (
    <li aria-label={name} className={done ? 'done' : undefined}>
      <span className="mark">{done && <Check className="i" aria-hidden />}</span>
      <span className="grow"><b>{name}</b>{done && <span className="vh"> Done.</span>}<small>{children}</small></span>
      {!done && guide && <a className="btn" href={GUIDE + guide} target="_blank" rel="noreferrer">Guide<span className="vh"> to {name}</span><ExternalLink className="i" aria-hidden /></a>}
      {!done && onOpen && <button className="btn main" onClick={onOpen}>Connect{' '}<span className="vh">{name}</span></button>}
      {!done && href && <Link className="btn" href={href}>Add</Link>}
      {below}
    </li>
  );
}

const AGAIN_MS = 2_000;

// Asked when the page opens and when you come back to it, for example from
// GitHub, and again and again while something runs. No answer: no list, since
// the map says what is wrong.
function useSetup({ id, reachable, operations }: ServerState): { setup: FirstSetup | null; refresh(): Promise<void> } {
  const [setup, setSetup] = useState<{ of: string; is: FirstSetup | null } | null>(null);
  const can = reachable && operations.includes('setup.get');
  const asking = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!can) return undefined;
    let over = false;
    let last = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      clearTimeout(timer);
      if (document.hidden) return;
      const mine = ++last;
      let running = false;
      try {
        const reply = await fetch(`/api/setup?server=${id}`, { redirect: 'manual', signal: AbortSignal.timeout(25_000) });
        if (over || mine !== last) return;
        if (reply.ok) {
          const is = (await reply.json()).setup as FirstSetup | null;
          if (over || mine !== last) return;
          setSetup({ of: id, is });
          running = is?.job?.state === 'running' || (is?.save ? is.save.result === null : false);
        }
      } catch { /* the next visit asks again */ }
      if (running && !over && mine === last) timer = setTimeout(read, AGAIN_MS);
    }
    asking.current = read;
    void read();
    document.addEventListener('visibilitychange', read);
    return () => { over = true; clearTimeout(timer); document.removeEventListener('visibilitychange', read); };
  }, [id, can]);
  const refresh = useCallback(() => asking.current(), []);
  return { setup: can && setup?.of === id ? setup.is : null, refresh };
}
