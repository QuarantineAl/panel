'use client';
import { Unplug } from 'lucide-react';
import NextLink from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { ServerState, StateView } from '../lib/view.ts';
import { Bar, Choices } from './Bar.tsx';
import { Details, Overview } from './Details.tsx';
import { isBad, isCurrent } from './labels.ts';
import { ServerMap } from './Map.tsx';
import { morph, OUT, rise, still } from './motion.ts';
import { TableView } from './TableView.tsx';
import { span } from './time.ts';
import { useServers, type Link } from './useServers.ts';

export function Panel({ initial, org, logo }: { initial: StateView; org: string; logo: string | null }) {
  const { state, now, link } = useServers(initial);
  const [serverId, setServerId] = useState<string | null>(null);
  const [view, setView] = useState('map');
  const [opening, setOpening] = useState(true); // the first second
  const [chosen, setChosen] = useState<string | null>(null);
  const page = useRef<HTMLElement>(null);

  const server = state.servers.find(({ id }) => id === serverId) ?? state.servers[0];
  const selected = server?.components.some(({ name }) => name === chosen) ? chosen : null;

  // On a small screen the details cover the page: move the focus with them.
  const before = useRef<string | null>(null);
  useEffect(() => {
    const find = (query: string) => page.current?.querySelector<HTMLElement>(query);
    const covers = matchMedia('(max-width: 1199px)').matches;
    // On a phone nothing else can be seen, so nothing else can be reached.
    const phone = matchMedia('(max-width: 860px)');
    const rest = () => document.querySelectorAll('header.bar, main > :not(aside)').forEach((e) => e.toggleAttribute('inert', phone.matches && !!selected));
    rest();
    phone.addEventListener('change', rest);
    if (selected && covers) find('aside [data-close]')?.focus({ preventScroll: true });
    if (!selected && before.current) {
      const name = CSS.escape(before.current);
      find(`[data-node="${name}"], [data-name="${name}"]`)?.focus({ preventScroll: true });
    }
    if (selected !== before.current && !still()) {
      find('aside .slide')?.animate([{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: OUT });
    }
    before.current = selected;
    return () => phone.removeEventListener('change', rest);
  }, [selected]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setChosen(null); };
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  }, []);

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
      <><Bar org={org} logo={logo} />
        <main className="page plain"><Notice link={link} now={now} state={state} />
          <h1>No servers yet</h1>
          <p className="sub">Join a server, and everything that runs on it shows here.</p>
          <p><NextLink className="btn main" href="/servers">Add a server</NextLink></p>
        </main></>
    );
  }

  const current = link === 'ok' && isCurrent(server);
  const props = { server, current, now, onSelect: setChosen };
  const names = new Set(state.servers.map(({ environment }) => environment));
  const { title, sub } = heading(server, link, now);
  return (
    <>
      <Bar org={org} logo={logo}>
        <Choices name="Server" value={server.id} onChange={setServerId} choices={state.servers.map((one) => ({
          value: one.id,
          label: names.size === state.servers.length ? one.environment : `${one.environment} (${one.domain})`,
          mark: link !== 'ok' || !isCurrent(one) ? 'gone' : one.components.some(isBad) ? 'bad' : 'good',
        }))} />
        <Choices name="View" value={view} onChange={changeView} choices={[{ value: 'map', label: 'Map' }, { value: 'table', label: 'Table' }]} />
        <NextLink className="btn quiet" href="/servers">Servers</NextLink>
      </Bar>
      <main className={['page', !current && 'gone', selected && 'open'].filter(Boolean).join(' ')} ref={page}>
        <div className="head"><div><Title text={title} /><p className="sub">{current && <Beat at={server.reportedAt} />}{sub}</p></div></div>
        <Notice link={link} now={now} state={state} server={server} />
        <section aria-label="Components">
          {server.components.length > 0 && (view === 'map'
            ? <ServerMap server={server} current={current} opening={opening} selected={selected} onSelect={setChosen} />
            : <TableView server={server} current={current} onSelect={setChosen} />)}
        </section>
        <div className="below"><Overview {...props} /></div>
        <aside aria-label="Details"><div className="slide">
          {selected ? <Details {...props} name={selected} /> : <div className="insp"><Overview {...props} /></div>}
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
  return <h1 ref={h1}>{text}</h1>;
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

function Notice({ link, now, state, server }: { link: Link; now: number; state: StateView; server?: ServerState }) {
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
