'use client';
import { ChevronRight, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { usedBy } from '../lib/confirm.ts';
import { LABELS } from '../lib/state.ts';
import type { NodeView, ServerState } from '../lib/view.ts';
import { ComponentChange, doing } from './ComponentChange.tsx';
import { Restart } from './Restart.tsx';
import { Settings } from './Settings.tsx';
import { Tile } from './icons.tsx';
import { isBad } from './labels.ts';
import { span } from './time.ts';
import type { Job } from './useComponentChange.ts';

type Props = { server: ServerState; current: boolean; now: number; onSelect(name: string | null): void; job: Job | null; refresh(): Promise<void> };

// One component.
export function Details({ server, current, now, onSelect, job, refresh, name }: Props & { name: string }) {
  const c = server.components.find((one) => one.name === name)!;
  const titled = (names: string[]) => names.map((n) => server.components.find((one) => one.name === n)).filter((one) => one !== undefined);
  const users = usedBy(c.name, server.components);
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
        {c.url && <Fact name="Address">{c.state === 'off' ? new URL(c.url).hostname : <a href={c.url} target="_blank" rel="noreferrer">{new URL(c.url).hostname}</a>}</Fact>}
        <Fact name="Version">{c.version || (c.default_version ? `${c.default_version}, the default` : "The platform's own")}</Fact>
        {c.needs.length > 0 && <Fact name="Needs">{chips(titled(c.needs))}</Fact>}
        {users.length > 0 && <Fact name="Used by">{chips(users)}</Fact>}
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
      {c.state === 'off' && server.host && <Meter name={`Memory on ${server.environment}`} total={server.host.memory_total} free={server.host.memory_available} />}
      <div className="acts">
        <ComponentChange server={server} current={current} now={now} c={c} job={job} refresh={refresh} onSelect={onSelect} />
        <Restart key={`restart ${server.id} ${c.name}`} server={server} current={current} c={c} changing={job?.change?.result === null} />
      </div>
      {c.settings && <Settings key={c.name} server={server} current={current} now={now} c={c} job={job} refresh={refresh} />}
    </div>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => <><dt>{name}</dt><dd>{children}</dd></>;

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
const STEPS: Record<string, string> = { email: 'Email', backups: 'Backups', apps: 'First apps', server: 'Second server' };
export function Overview({ server, current, now, onSelect, job, aside = [], onAside }: Props & { aside?: string[]; onAside?(): void }) {
  const change = job?.change?.result === null ? job.change : null;
  const bad = current ? server.components.filter(isBad) : [];
  return (
    <>
      {change && (
        <div className="sec">
          <h3>Changing now</h3>
          <button className="issue" onClick={() => onSelect(change.app)}>
            <span>{server.components.find(({ name }) => name === change.app)?.title ?? change.app}<small>{doing(change)}</small></span>
            <ChevronRight className="i" aria-hidden />
          </button>
        </div>
      )}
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
      {aside.length > 0 && (
        <div className="sec">
          <h3>Set aside</h3>
          <button className="issue calm" onClick={onAside}>
            <span>{aside.map((step) => STEPS[step]).join(', ')}<small>Show the list again</small></span>
            <ChevronRight className="i" aria-hidden />
          </button>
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
