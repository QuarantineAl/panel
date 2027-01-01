'use client';
import { Check, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { aside as setAside } from '../app/setup/actions.ts';
import type { FirstSetup } from '../lib/setup.ts';
import type { NodeView, ServerState } from '../lib/view.ts';
import { Backups, waitsForKey } from './Backups.tsx';
import { memory } from './ComponentChange.tsx';
import { Command } from './Copy.tsx';
import { Email, TestMail } from './Email.tsx';
import { Tile } from './icons.tsx';
import { SetupGitHub } from './SetupGitHub.tsx';
import { span } from './time.ts';
import { whyGitHub } from './why.tsx';

const GUIDE = 'https://github.com/QuarantineAl/platform/blob/main/docs/site/';

// Apps, and not the panel or the platform's own parts.
const choosable = (c: NodeView) => (c.category === 'tools' || c.category === 'apps') && !c.always_on && c.lock !== 'platform';
export type SetupState = ReturnType<typeof useSetup>;

// The files are in git before the first deploy has worked.
const deploying = ({ git, save }: FirstSetup) => git === 'saved' && save !== null && (save.result === null || save.again);

// What is done, by what the server says. `apps`: one is enough, the map has the others.
function doneOf(setup: FirstSetup, server: ServerState, servers: number): Record<string, boolean> {
  return {
    github: setup.git === 'saved' && !deploying(setup), email: setup.email, backups: setup.backup.state === 'on' && setup.backup.last !== '',
    apps: server.components.some((c) => choosable(c) && c.state !== 'off'), server: servers > 1,
  };
}
export const isOver = (setup: FirstSetup, server: ServerState, servers: number): boolean =>
  Object.entries(doneOf(setup, server, servers)).every(([step, done]) => done || (step !== 'github' && setup.aside.includes(step)));

// What is left to do on a server made with `quarantine setup`.
// `problem`: GitHub sent the person back with it. `reopened`: shown again
// after everything left was set aside.
type Props = { server: ServerState; servers: number; org: string; now: number; problem?: string; state: SetupState; reopened?: boolean; onSelect(name: string): void };
export function SetupList({ server, servers, org, now, problem, state: { setup, refresh }, reopened = false, onSelect }: Props) {
  const [opened, setOpened] = useState<string | null>(problem === undefined ? null : 'github');
  const [moving, setMoving] = useState(false);
  const [stuck, setStuck] = useState<{ step: string; why: string } | null>(null); // "Later" that did not work
  const [closed, setClosed] = useState<string[]>([]); // failures whose form was closed
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const over = !setup || (isOver(setup, server, servers) && !reopened);
  // The button that was pressed is gone with the list, or before it came.
  useEffect(() => { if (reopened) title.current?.focus({ preventScroll: true }); }, [reopened]);
  useEffect(() => { if (over && moved.current) document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true }); }, [over]);
  if (over) return null;
  const { backup, job } = setup;
  const done = doneOf(setup, server, servers);
  const saved = done.github;
  const able = server.operations.includes('github.create');
  const more = server.operations.includes('smtp.test');
  const manage = server.access === 'manage';
  const may = able && manage;
  const connecting = may && !saved && (opened === 'github' || setup.git !== 'local');
  const mailing = more && manage && saved && !done.email && (opened === 'email' || (setup.mail !== null && setup.mail.result !== 'done' && !closed.includes(setup.mail.id)));
  const failure = `${job?.name} ${job?.state} ${job?.error}`; // a job has no number
  const storing = more && manage && !done.backups && (opened === 'backups' || backup.state !== 'off' || (job?.name === 'backup.set' && job.state !== 'done' && !closed.includes(failure)));
  const first = 'Connect GitHub first: it is saved there.';
  const close = (step: string, which?: string) => {
    setOpened((now) => (now === step ? null : now));
    if (which) setClosed((old) => [...old, which]);
  };

  async function move(step: string, aside: boolean) {
    setMoving(true);
    setStuck(null);
    moved.current = true;
    let why: string | undefined;
    try { why = (await setAside(server.id, step, aside)).refused; } catch { why = 'panel_silent'; }
    if (why) setStuck({ step, why: { 'no-role': 'not_allowed', 'no-login': 'not_allowed', bad_request: 'not_reachable' }[why] ?? why });
    else if (aside) close(step);
    await refresh();
    setMoving(false);
  }
  // What each row that can wait has in common.
  const row = (step: string) => ({ done: done[step], aside: setup.aside.includes(step), busy: moving, problem: stuck?.step === step ? stuck.why : undefined, onAside: (aside: boolean) => move(step, aside) });
  const open = (step: string) => () => setOpened(step);
  return (
    <section className="setup" aria-labelledby="setup">
      <h2 id="setup" ref={title} tabIndex={-1}>Finish setting up {server.environment === 'prod' ? org : server.environment}</h2>
      <ol>
        <Row name="Server" done>{server.domain}</Row>
        <Row name="GitHub" done={saved} guide={able ? undefined : 'cli/setup.md#after-setup'} action="Connect" onOpen={may && !connecting ? open('github') : undefined}
          below={connecting && <SetupGitHub server={server} setup={setup} now={now} problem={problem} refresh={refresh} />}>
          {saved ? setup.repository : <>This server has the only copy of its settings. On GitHub they are safe, and a merge deploys.</>}
        </Row>
        <Row name="Email" {...row('email')} guide={more ? undefined : 'guides/organizations/by-hand.md#7-set-up-email-in-zitadel'} onOpen={more && manage && saved && !mailing ? open('email') : undefined}
          below={mailing ? <Email server={server} setup={setup} org={org} now={now} refresh={refresh} onClose={() => close('email', setup.mail?.id)} /> : done.email && more && manage && <TestMail server={server} />}>
          {done.email ? 'Invitations are sent.' : <>Without it nobody gets an invitation. {more && !saved && first}</>}
        </Row>
        <Row name="Backups" {...row('backups')} guide={more ? undefined : 'guides/backups.md'} onOpen={more && manage && !storing ? open('backups') : undefined}
          below={storing && <Backups server={server} setup={setup} now={now} refresh={refresh} onClose={() => close('backups', failure)} />}>
          {done.backups ? `They run every night. The last one was ${span(backup.last, now)} ago.`
            : backup.state === 'off' ? 'Your data is only on this server.' : waitsForKey(setup) ? 'The storage doesn\'t know this server yet.' : 'Set up. The first one is still to come.'}
        </Row>
        <Row name="First apps" {...row('apps')} action="Choose" onOpen={saved && opened !== 'apps' ? open('apps') : undefined}
          below={saved && opened === 'apps' && !done.apps && <Apps server={server} onSelect={onSelect} />}>
          {done.apps ? 'The map has the others.' : <>Ready-made ones, such as a password vault. {!saved && first}</>}
        </Row>
        <Row name="Second server" {...row('server')} href="/servers">{done.server ? `${servers} servers.` : 'To try changes before everyone gets them.'}</Row>
      </ol>
      {(manage || able) && (
        <div className="may">
          <p>{manage ? `This panel may change everything on ${server.environment}, so that you can set it up from here. When you are done, you can let it only look:`
            : `This panel may not set up ${server.environment} now. To go on from here, allow it on the server:`}</p>
          <Command text={`sudo quarantine panel access ${manage ? 'view' : 'manage'}`} />
        </div>
      )}
    </section>
  );
}

// The switch itself is beside the map, where it always is.
function Apps({ server, onSelect }: { server: ServerState; onSelect(name: string): void }) {
  const free = server.host?.memory_available;
  return (
    <div className="connect">
      {free !== undefined && <p>{(free / 1e9).toFixed(1)} GB of memory is free on {server.environment}.</p>}
      <ul className="apps">
        {server.components.filter((c) => choosable(c) && c.lock === '' && c.state === 'off').map((c) => (
          <li key={c.name}><button onClick={() => onSelect(c.name)}>
            <Tile name={c.name} category={c.category} />
            <span className="grow"><b>{c.title}</b><small>{c.summary}</small></span>
            {c.memory > 0 && <small>{memory(c.memory)}</small>}
          </button></li>
        ))}
      </ul>
    </div>
  );
}

type RowProps = {
  name: string; done?: boolean; guide?: string; href?: string; action?: string; onOpen?(): void; below?: ReactNode; children: ReactNode;
  aside?: boolean; busy?: boolean; problem?: string; onAside?(aside: boolean): void; // only for a step that can wait
};
function Row({ name, done = false, guide, href, action = 'Set up', onOpen, below, children, aside = false, busy, problem, onAside }: RowProps) {
  const about = <>{' '}<span className="vh">{name}</span></>;
  const waits = aside && !done;
  const line = useRef<HTMLLIElement>(null);
  // The button goes away when it is pressed, so the keyboard stays in the row.
  const press = (work: () => void) => () => { line.current!.focus({ preventScroll: true }); work(); };
  return (
    <li ref={line} tabIndex={-1} aria-label={name} className={done ? 'done' : waits ? 'later' : undefined}>
      <span className="mark">{done && <Check className="i" aria-hidden />}</span>
      <span className="grow"><b>{name}</b>{done && <span className="vh"> Done.</span>}<small>{waits ? 'Set aside.' : children}</small></span>
      {waits ? <button className="btn" disabled={busy} onClick={press(() => onAside!(false))}>Take up{about}</button> : !done && (
        <>{onAside && <button className="btn quiet" disabled={busy} aria-label={`Later: ${name}`} onClick={press(() => onAside(true))}>Later</button>}
          {guide && <a className="btn" href={GUIDE + guide} target="_blank" rel="noreferrer">Guide<span className="vh"> to {name}</span><ExternalLink className="i" aria-hidden /></a>}
          {onOpen && <button className="btn main" onClick={press(onOpen)}>{action}{about}</button>}
          {href && <Link className="btn" href={href}>Add</Link>}</>
      )}
      {problem && <p className="why" role="alert">{whyGitHub(problem)}</p>}
      {!waits && below}
    </li>
  );
}

const AGAIN_MS = 2_000; // while something runs
const IDLE_MS = 15_000; // another admin, or the server itself, may go on

// Asked when the page opens and when you come back to it, for example from
// GitHub, and then again and again. Without an answer the last one stays, and
// if there was none, no list: the map says what is wrong.
export function useSetup(server: ServerState | undefined): { setup: FirstSetup | null; refresh(): Promise<void> } {
  const [setup, setSetup] = useState<{ of: string; is: FirstSetup | null } | null>(null);
  const id = server?.id;
  const can = server !== undefined && server.reachable && server.operations.includes('setup.get');
  const asking = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!can) return undefined;
    let over = false;
    let last = 0;
    let running = false;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      clearTimeout(timer);
      if (document.hidden) return;
      const mine = ++last;
      try {
        const reply = await fetch(`/api/setup?server=${id}`, { redirect: 'manual', signal: AbortSignal.timeout(25_000) });
        if (over || mine !== last) return;
        if (reply.ok) {
          const is = (await reply.json()).setup as FirstSetup | null;
          if (over || mine !== last) return;
          setSetup({ of: id!, is });
          if (!is) return; // not a new server, and it never will be
          running = is.job?.state === 'running' || is.save?.result === null || is.mail?.result === null;
        }
      } catch { /* asked again below */ }
      if (!over && mine === last) timer = setTimeout(read, running ? AGAIN_MS : IDLE_MS);
    }
    asking.current = read;
    void read();
    document.addEventListener('visibilitychange', read);
    return () => { over = true; clearTimeout(timer); document.removeEventListener('visibilitychange', read); };
  }, [id, can]);
  const refresh = useCallback(() => asking.current(), []);
  return { setup: can && setup !== null && setup.of === id ? setup.is : null, refresh };
}
