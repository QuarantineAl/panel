'use client';
import { ChevronRight, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { LABELS } from '../lib/state.ts';
import type { NodeView, ServerState } from '../lib/view.ts';
import { Command } from './Copy.tsx';
import { Tile } from './icons.tsx';
import { isBad } from './labels.ts';
import { span } from './time.ts';

type Props = { server: ServerState; current: boolean; now: number; onSelect(name: string | null): void };

// One component.
export function Details({ server, current, now, onSelect, name }: Props & { name: string }) {
  const c = server.components.find((one) => one.name === name)!;
  const on = server.components.filter(({ state }) => state !== 'off');
  const titled = (names: string[]) => names.map((n) => server.components.find((one) => one.name === n)).filter((one) => one !== undefined);
  const usedBy = on.filter(({ needs }) => needs.includes(c.name));
  const chips = (list: NodeView[]) => list.map((one) => <button className="chip" key={one.name} onClick={() => onSelect(one.name)}>{one.title}</button>);
  return (
    <div className="insp">
      <div className="ihead">
        <Tile name={c.name} category={c.category} />
        <h2>{c.title}</h2>
        <button className="icon-btn" data-close onClick={() => onSelect(null)} aria-label="Close details"><X className="i" aria-hidden /></button>
      </div>
      <span className={`pill ${current ? c.state : ''}`}>
        {current ? '' : 'Was: '}{LABELS[c.state]}{current && c.since ? ` for ${span(c.since, now)}` : ''}
      </span>
      {c.why.length > 0 && <ul className="why">{c.why.map((line) => <li key={line}>{line}</li>)}</ul>}
      {c.summary && <p className="about">{c.summary}</p>}
      <dl className="facts">
        {c.url && c.state !== 'off' && <Fact name="Address"><a href={c.url} target="_blank" rel="noreferrer">{new URL(c.url).hostname}</a></Fact>}
        <Fact name="Version">{c.version || "The platform's own"}</Fact>
        {c.needs.length > 0 && <Fact name="Needs">{chips(titled(c.needs))}</Fact>}
        {usedBy.length > 0 && <Fact name="Used by">{chips(usedBy)}</Fact>}
        {c.containers.length > 0 && (
          <Fact name="Containers">
            {c.containers.map((one, i) => (
              <div className="cont" key={i}>
                <span className={`dot ${!current || (!one.running && !one.bad) ? 'gone' : one.bad ? 'bad' : ''}`} />{one.service}
                {!one.running && !one.bad && <span className="mute">finished</span>}
              </div>
            ))}
          </Fact>
        )}
      </dl>
      <Change c={c} />
    </div>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => <><dt>{name}</dt><dd>{children}</dd></>;

// The panel only looks. This is how to change it on the server.
const BUILT_IN: Record<string, ReactNode> = {
  signoz: <>Set <code>observability</code> in the environment&apos;s <code>manifest.yaml</code>.</>,
  vpn: <>Set <code>vpn</code> in the environment&apos;s <code>manifest.yaml</code>.</>,
  runner: <>Set it up with <code>quarantine runner configure</code>.</>,
};
function Change({ c }: { c: NodeView }) {
  if (c.always_on) return <div className="act"><h3>Always on</h3><p>The platform can&apos;t run without it.</p></div>;
  if (Object.hasOwn(BUILT_IN, c.name)) return <div className="act"><h3>To change it</h3><p>{BUILT_IN[c.name]}</p></div>;
  return (
    <div className="act">
      {c.state === 'off'
        ? <><h3>To turn it on</h3><Command text={`quarantine app add ${c.name}`} /></>
        : <><h3>To turn it off</h3><p>Its data is kept.</p><Command text={`quarantine app remove ${c.name}`} />
          <h3>To change its version</h3><Command text={`quarantine app add ${c.name} --version <version>`} /></>}
      <p>This changes <code>manifest.yaml</code>. Commit it, then deploy.</p>
    </div>
  );
}

const gb = (bytes: number) => (bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0);
function Meter({ name, total, free }: { name: string; total: number; free: number }) {
  if (total <= 0) return null;
  const used = Math.max(0, total - free);
  return (
    <div className="meter">
      <div>{name}<span>{gb(used)} of {gb(total)} GB</span></div>
      <i style={{ '--v': Math.min(1, used / total) } as React.CSSProperties} />
    </div>
  );
}

// The server itself, while no component is chosen.
export function Overview({ server, current, now, onSelect }: Props) {
  const bad = current ? server.components.filter(isBad) : [];
  return (
    <>
      {bad.length > 0 && (
        <div className="sec">
          <h3>Needs attention</h3>
          {bad.map((c) => (
            <button className="issue" key={c.name} onClick={() => onSelect(c.name)}>
              <span>{c.title}<small>{c.why[0] ?? LABELS[c.state]}{c.since ? `, for ${span(c.since, now)}` : ''}</small></span>
              <ChevronRight className="i" aria-hidden />
            </button>
          ))}
        </div>
      )}
      <div className="sec">
        <h3>This server</h3>
        {server.host && <Meter name="Memory" total={server.host.memory_total} free={server.host.memory_available} />}
        {server.host && <Meter name="Disk" total={server.host.disk_total} free={server.host.disk_available} />}
        <dl className="facts">
          {server.coreVersion && <Fact name="Platform">{server.coreVersion}</Fact>}
          <Fact name="Address">{server.domain}</Fact>
        </dl>
      </div>
    </>
  );
}
