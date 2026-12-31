'use client';
import { Check, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import type { FirstSetup } from '../lib/setup.ts';
import type { ServerState } from '../lib/view.ts';
import { Command } from './Copy.tsx';

const GUIDE = 'https://github.com/QuarantineAl/platform/blob/main/docs/site/';

// What is left to do on a server made with `quarantine setup`.
export function SetupList({ server, servers, org }: { server: ServerState; servers: number; org: string }) {
  const setup = useSetup(server);
  if (!setup) return null;
  const saved = setup.git === 'saved';
  return (
    <section className="setup" aria-labelledby="setup">
      <h2 id="setup">Finish setting up {org}</h2>
      <ol>
        <Row name="Server" done>{server.domain}</Row>
        <Row name="GitHub" done={saved} guide="cli/setup.md#after-setup">
          {saved ? setup.repository : 'This server has the only copy of its settings. On GitHub they are safe, and a merge deploys.'}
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

function Row({ name, done = false, guide, href, children }: { name: string; done?: boolean; guide?: string; href?: string; children: ReactNode }) {
  return (
    <li aria-label={name} className={done ? 'done' : undefined}>
      <span className="mark">{done && <Check className="i" aria-hidden />}</span>
      <span className="grow"><b>{name}</b>{done && <span className="vh"> Done.</span>}<small>{children}</small></span>
      {!done && guide && <a className="btn" href={GUIDE + guide} target="_blank" rel="noreferrer">Guide<span className="vh"> to {name}</span><ExternalLink className="i" aria-hidden /></a>}
      {!done && href && <Link className="btn" href={href}>Add</Link>}
    </li>
  );
}

// Asked when the page opens and when you come back to it, for example from
// the guide. No answer: no list, since the map says what is wrong.
function useSetup({ id, reachable, operations }: ServerState): FirstSetup | null {
  const [setup, setSetup] = useState<{ of: string; is: FirstSetup | null } | null>(null);
  const can = reachable && operations.includes('setup.get');
  useEffect(() => {
    if (!can) return;
    let over = false;
    async function read() {
      if (document.hidden) return;
      try {
        const reply = await fetch(`/api/setup?server=${id}`, { redirect: 'manual', signal: AbortSignal.timeout(25_000) });
        if (reply.ok && !over) setSetup({ of: id, is: (await reply.json()).setup });
      } catch { /* the next visit asks again */ }
    }
    void read();
    document.addEventListener('visibilitychange', read);
    return () => { over = true; document.removeEventListener('visibilitychange', read); };
  }, [id, can]);
  return can && setup?.of === id ? setup.is : null;
}
