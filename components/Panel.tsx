'use client';
import { Unplug } from 'lucide-react';
import NextLink from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { ServerState, StateView } from '../lib/view.ts';
import { Bar, Choices } from './Bar.tsx';
import { Details, Overview } from './Details.tsx';
import { isBad, isCurrent } from './labels.ts';
import { ServerChoices, useServerChoice } from './ServerChoice.tsx';
import { ServerMap } from './Map.tsx';
import { isOver, SetupList, useSetup } from './SetupList.tsx';
import { morph, OUT, rise, still } from './motion.ts';
import { TableView } from './TableView.tsx';
import { span } from './time.ts';
import { useComponentChange } from './useComponentChange.ts';
import { useServers, type Link } from './useServers.ts';
import { useSide } from './useSide.ts';

export function Panel({ initial, org, logo, wanted, problem }: { initial: StateView; org: string; logo: string | null; wanted?: string; problem?: string }) {
  const { state, now, link } = useServers(initial);
  const [view, setView] = useState('map');
  const [opening, setOpening] = useState(true); // the first second
  const [chosen, setChosen] = useState<string | null>(null);
  const page = useRef<HTMLElement>(null);

  const { server, choose, key } = useServerChoice(state.servers, wanted, state.servers[0]);
  // What GitHub sent the person back with: of this server, and shown once.
  const [sent, setSent] = useState(problem && server ? { of: server.id, problem } : null);
  useEffect(() => {
    const now = new URL(location.href);
    if (now.searchParams.has('github')) { now.searchParams.delete('github'); history.replaceState(null, '', now.pathname + now.search); }
  }, []);
  const { job, refresh } = useComponentChange(server);
  const setup = useSetup(server);
  const [reopened, setReopened] = useState<string | null>(null); // the server whose list is shown again
  const selected = server?.components.some(({ name }) => name === chosen) ? chosen : null;

  useSide(page, selected, (name) => `[data-node="${name}"], [data-name="${name}"]`, () => setChosen(null));

  useEffect(() => {
    const over = setTimeout(() => setOpening(false), 1_300);
    return () => clearTimeout(over);
  }, []);

  // A box on the map becomes its row in the table, and back: for the length
  // of the change, the icon and the name of each are one thing to the browser.
  const changes = useRef(0);
  const changeView = (next: string) => {
    if (next === view) return;
    const mine = ++changes.current;
    const pair = (on: boolean) => page.current?.querySelectorAll<HTMLElement>('[data-node], [data-name]').forEach((e) => {
      const name = e.dataset.node ?? e.dataset.name;
      e.querySelector<HTMLElement>('.tile')!.style.viewTransitionName = on ? `tile-${name}` : '';
      e.querySelector<HTMLElement>('.nm')!.style.viewTransitionName = on ? `name-${name}` : '';
    });
    if (!still()) pair(true);
    morph('view', () => { flushSync(() => { setView(next); setOpening(false); }); if (!still()) pair(true); }, { done: () => { if (mine === changes.current) pair(false); } });
  };

  if (!server) {
    return (
      <><Bar org={org} logo={logo} here="map" />
        <main className="page plain"><Notice link={link} now={now} state={state} />
          <h1>No servers yet</h1>
          <p className="sub">Join a server, and everything that runs on it shows here.</p>
          <p><NextLink className="btn main" href="/servers">Add a server</NextLink></p>
        </main></>
    );
  }

  const current = link === 'ok' && isCurrent(server);
  const props = { server, current, now, onSelect: setChosen, job, refresh };
  // Everything left was set aside: a way back to it, and a mark for backups.
  const waits = setup.setup && reopened !== server.id && isOver(setup.setup, server, state.servers.length) ? setup.setup.aside : [];
  const aside = { aside: waits, onAside: () => { setReopened(server.id); page.current?.scrollIntoView(); } };
  const { title, sub } = heading(server, link, now);
  return (
    <>
      <Bar org={org} logo={logo} here="map" server={key}>
        <ServerChoices servers={state.servers} link={link} value={key} onChange={(next) => { setSent(null); choose(next); }} />
        <Choices name="View" value={view} onChange={changeView} choices={[{ value: 'map', label: 'Map' }, { value: 'table', label: 'Table' }]} />
      </Bar>
      <main className={['page', !current && 'gone', selected && 'open'].filter(Boolean).join(' ')} ref={page}>
        <div className="head"><div><Title text={title} /><p className="sub">{current && <Beat at={server.reportedAt} />}{sub}</p></div></div>
        <div className="above">
          <Notice link={link} now={now} state={state} server={server} />
          <SetupList key={server.id} server={server} servers={state.servers.length} org={org} now={now} problem={sent?.of === server.id ? sent.problem : undefined} state={setup} reopened={reopened === server.id} onSelect={setChosen} />
        </div>
        <section aria-label="Components">
          {server.components.length > 0 && (view === 'map'
            ? <ServerMap server={server} current={current} opening={opening} selected={selected} onSelect={setChosen} noBackups={waits.includes('backups') && !setup.setup!.backup.last ? aside.onAside : undefined} />
            : <TableView server={server} current={current} onSelect={setChosen} />)}
        </section>
        <div className="below"><Overview {...props} {...aside} /></div>
        <aside aria-label="Details"><div className="slide">
          {selected ? <Details {...props} name={selected} /> : <div className="insp"><Overview {...props} {...aside} /></div>}
        </div></aside>
      </main>
      <div className="vh" role="status">{title}</div>
    </>
  );
}

function Title({ text }: { text: string }) {
  const h1 = useRef<HTMLHeadingElement>(null);
  const last = useRef(text);
  useLayoutEffect(() => {
    if (last.current !== text) rise(h1.current!);
    last.current = text;
  }, [text]);
  return <h1 ref={h1} tabIndex={-1}>{text}</h1>;
}

// Beats once for every report that really arrived.
function Beat({ at }: { at: string | null }) {
  const dot = useRef<HTMLSpanElement>(null);
  const last = useRef(at);
  useEffect(() => {
    if (last.current !== at && !still()) {
      dot.current!.animate([{ opacity: 0.7, transform: 'none' }, { opacity: 0, transform: 'scale(2.5)' }], { duration: 900, easing: OUT, pseudoElement: '::after' });
    }
    last.current = at;
  }, [at]);
  return <span className="beat" ref={dot} />;
}

function heading(server: ServerState, link: Link, now: number): { title: string; sub: string } {
  const { environment: env, reportedAt } = server;
  const old = reportedAt ? `Showing the last state it reported, ${span(reportedAt, now)} ago.` : 'It has not reported anything yet.';
  if (!server.lastSeenAt || (server.reachable && !server.problem && !server.components.length)) return { title: `Waiting for ${env}`, sub: 'It joined, and has not reported yet. That takes a few seconds when its agent runs.' };
  if (!server.reachable) return { title: `${env} is not reachable`, sub: old };
  if (server.problem) return { title: `${env}'s status can't be read`, sub: old };
  if (link !== 'ok') return { title: `${env}, as it was`, sub: old };
  const on = server.components.filter(({ state }) => state !== 'off');
  const bad = on.filter(isBad).length;
  const starting = on.filter(({ state }) => state === 'starting').length;
  const part = (n: number, one: string, more: string) => `${n} of ${on.length} components on ${env} ${n > 1 ? more : one}`;
  return {
    title: bad ? part(bad, 'needs attention', 'need attention') : starting ? part(starting, 'is starting', 'are starting') : `Everything on ${env} is running`,
    sub: `${server.summary.running} running. Updated every few seconds.`,
  };
}

export function Notice({ link, now, state, server }: { link: Link; now: number; state: StateView; server?: ServerState }) {
  let text: ReactNode = null;
  // Hidden from screen readers: they would read the alert again every 5
  // seconds. The line under the title says it too.
  const time = (from: string) => <span aria-hidden="true">{span(from, now)}</span>;
  if (link === 'signed-out') text = <>Your session ended. <a href="/oauth2/start?rd=%2F">Sign in again</a></>;
  else if (link === 'lost') text = <>Connection lost, showing the state from {time(state.now)} ago.</>;
  else if (server && !server.lastSeenAt) text = <>Nothing after a minute? Turn on its agent: <code>quarantine app add panel-agent</code></>;
  else if (server && !server.reachable) {
    text = <>Nothing heard for {time(server.lastSeenAt!)}. What runs on it may still be fine; the panel just can&apos;t tell. On the server, look at <code>docker logs quarantine-panel-agent</code>.</>;
  } else if (server?.problem === 'unreadable') {
    text = <>This server&apos;s status can&apos;t be read. Its platform and this panel are versions that don&apos;t understand each other: update the older one.</>;
  } else if (server?.problem === 'unavailable') {
    text = <>This server&apos;s status can&apos;t be read: the server did not give it. On the server, run <code>quarantine status --json</code> to see why.</>;
  }
  return text && <div className="notice" role="alert"><Unplug className="i" aria-hidden /><span>{text}</span></div>;
}
