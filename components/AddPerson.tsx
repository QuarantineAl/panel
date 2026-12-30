'use client';
import { useState } from 'react';
import type { App } from '../lib/messages.ts';
import { Head, Said, type Message } from './Person.tsx';
import { Roles } from './Roles.tsx';

const MOST_ROLES = 10;
export type NewPerson = { email: string; given_name: string; family_name: string; roles: { app: string; role: string }[] };
type Props = { environment: string; apps: App[] | null | undefined; busy: string | null; message: Message; onAdd(person: NewPerson): void; onClose(): void };

export function AddPerson({ environment, apps, busy, message, onAdd, onClose }: Props) {
  const [roles, setRoles] = useState<NewPerson['roles']>([]);
  const has = (app: string, role: string) => roles.some((one) => one.app === app && one.role === role);
  const full = roles.length >= MOST_ROLES;
  return (
    <div className="insp">
      <Head title={`Add a person to ${environment}`} onClose={onClose} />
      <p className="about">They get an email to choose a password.</p>
      <form className="new" onSubmit={(event) => {
        event.preventDefault();
        const get = (name: string) => String(new FormData(event.currentTarget).get(name)).trim();
        if (!busy) onAdd({ email: get('email'), given_name: get('given_name'), family_name: get('family_name'), roles });
      }}>
        <label>Email<input className="field" name="email" type="email" required maxLength={254} autoComplete="off" autoFocus /></label>
        <label>First name<input className="field" name="given_name" required maxLength={100} autoComplete="off" /></label>
        <label>Last name<input className="field" name="family_name" required maxLength={100} autoComplete="off" /></label>
        <div className="act">
          <h3>Roles</h3>
          {apps === undefined ? <p>Reading the apps&apos; roles…</p> : !apps ? <p>The apps&apos; roles could not be read. You can give roles later.</p> : (
            <>
              <p>{full ? `That is the most for one go: ${MOST_ROLES}. Give more afterwards.` : 'You can change them later.'}</p>
              <Roles apps={apps} has={has} locked={busy !== null} onChange={(app, role, on) => {
                if (on && full) return;
                setRoles(on ? [...roles, { app: app.app, role }] : roles.filter((one) => one.app !== app.app || one.role !== role));
              }} />
            </>
          )}
        </div>
        <Said message={message} />
        <button className="btn main" disabled={busy !== null} aria-busy={busy === 'add'}>{busy === 'add' ? 'Adding…' : 'Add and send the email'}</button>
      </form>
    </div>
  );
}
