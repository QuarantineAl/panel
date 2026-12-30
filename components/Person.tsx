'use client';
import { X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { App, Person } from '../lib/messages.ts';
import { Confirm } from './Confirm.tsx';
import { Roles } from './Roles.tsx';

export type Message = { good: boolean; text: ReactNode } | null;
export const Said = ({ message }: { message: Message }) => (
  <div role="status" aria-live="polite">{message && <p className={`said ${message.good ? 'good' : ''}`}>{message.text}</p>}</div>
);
export const Head = ({ title, onClose }: { title: string; onClose(): void }) => (
  <div className="ihead"><h2>{title}</h2><button className="icon-btn" data-close onClick={onClose} aria-label="Close"><X className="i" aria-hidden /></button></div>
);

const STATES: Record<string, string> = { locked: 'Locked out after wrong passwords', inactive: 'Turned off' };
// What stands out about someone. Being a Zitadel admin is no problem, so it
// doesn't look like one.
function flags(person: Person): string[] {
  return [
    person.shared_email && 'Two accounts have this email',
    STATES[person.state],
    !person.email_verified && !person.shared_email && 'Email not confirmed yet',
  ].filter((one) => typeof one === 'string');
}

export const Flags = ({ person }: { person: Person }) => (
  <>
    {person.zitadel_admin && <span className="pill">Zitadel admin</span>}
    {flags(person).map((flag) => <span className="pill unexpected" key={flag}>{flag}</span>)}
  </>
);

type Props = {
  person: Person;
  known: boolean; // false: a change was sent, and they could not be read again
  apps: App[] | null | undefined; // null: could not be read; undefined: not yet
  environment: string;
  canChange: boolean;
  busy: string | null;
  message: Message;
  onRole(app: App, role: string, on: boolean): void;
  onInvite(): void;
  onRemove(typed: string): void;
  onRead(): Promise<unknown>;
  onClose(): void;
};

export function PersonDetails({ person, known, apps, environment, canChange, busy, message, onRole, onInvite, onRemove, onRead, onClose }: Props) {
  const [reading, setReading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const has = (app: string, role: string) => person.roles.some((one) => one.app === app && one.role === role);
  const isPanelAdmin = has('panel', 'panel:admin');
  const may = canChange && !person.shared_email;
  const mayRemove = may && person.team && !person.zitadel_admin && !isPanelAdmin;
  const lists = (apps ?? []).filter((app) => app.note && person.roles.some((one) => one.app === app.app));
  // Of apps that are off now, or that this server's catalog doesn't know.
  const other = person.roles.filter((one) => !apps?.some((app) => app.app === one.app && app.roles.some(({ key }) => key === one.role)));
  return (
    <div className="insp">
      <Head title={person.name || person.email} onClose={onClose} />
      <p className="who">{person.email || 'No email'}<span className="mute"> on {environment}</span></p>
      <Flags person={person} />
      {!person.team && <p className="about">They signed up through an app, which keeps its people apart from the team.</p>}
      <Said message={message} />
      {!known && (
        <div className="act">
          <p>Their account may have changed, and the server didn&apos;t answer when the panel looked.</p>
          <button className="btn" disabled={reading || busy !== null} onClick={async () => { setReading(true); await onRead(); setReading(false); }}>{reading ? 'Reading…' : 'Read again'}</button>
        </div>
      )}
      {known && may && !person.zitadel_admin && !person.email_verified && (
        <button className="btn" onClick={onInvite} disabled={busy !== null} aria-busy={busy === 'invite'}>{busy === 'invite' ? 'Sending…' : 'Send the email again'}</button>
      )}
      {known && <div className="act">
        <h3>Roles</h3>
        {apps === undefined ? <p>Reading the apps&apos; roles…</p> : !apps ? <p>The apps&apos; roles could not be read. Reload the page to try again.</p> : (
          <>
            {may && <p>New roles count from their next sign-in.</p>}
            <Roles apps={apps} has={has} busy={busy} locked={busy !== null} onChange={may ? onRole : undefined} />
          </>
        )}
        {apps && other.length > 0 && <p>Also: {other.map((one) => `${one.role} (${one.app})`).join(', ')}</p>}
      </div>}
      {known && canChange && (
        <div className="act">
          {person.shared_email ? <p>The panel can&apos;t tell these two accounts apart, so it changes neither. Sort it out in the Zitadel Console.</p>
          : person.zitadel_admin ? <p>Zitadel admins are removed in the Zitadel Console.</p>
          : isPanelAdmin ? <p>To remove a panel admin, use <code>quarantine user</code> on the server.</p>
          : !person.team ? <p>Their account is removed in the app they signed up with.</p>
          : removing && mayRemove ? (
            <Confirm type={person.email} action={`Remove from ${environment}`} danger busy={busy === 'remove'} waiting={busy !== null} onConfirm={onRemove} onCancel={() => setRemoving(false)}>
              <h3>Remove {person.name || person.email}?</h3>
              <ul className="plainlist">
                <li>This can&apos;t be undone.</li>
                <li>It counts for {environment} only.</li>
                <li>What they made in the apps stays there.</li>
                {lists.map((app) => <li key={app.app}>{app.title}: {app.note}</li>)}
              </ul>
            </Confirm>
          ) : <button className="btn" onClick={() => setRemoving(true)} disabled={busy !== null}>Remove from {environment}…</button>}
        </div>
      )}
    </div>
  );
}
