'use client';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { App } from '../lib/messages.ts';
import { settle } from './motion.ts';

type Props = {
  apps: App[];
  has(app: string, role: string): boolean;
  busy?: string | null; // `app role` that is being changed
  locked: boolean; // nothing can be changed now
  onChange?(app: App, role: string, on: boolean): void; // without it: only to read
};

const PANEL_ADMIN = 'panel:admin';

// Every app with its roles, as checkboxes.
export function Roles({ apps, has, busy, locked, onChange }: Props) {
  return apps.map((app) => (
    <fieldset className="app" key={app.app}>
      <legend>{app.title}</legend>
      {app.open && <p>Anyone with an account can open it. Roles only decide what they may do there.</p>}
      {app.note && <p>{app.note}</p>}
      {app.roles.map(({ key, title }) => {
        const fixed = key === PANEL_ADMIN;
        const id = `${app.app} ${key}`;
        return (
          <Check key={key} on={has(app.app, key)} busy={busy === id} off={!onChange || fixed || locked}
            onChange={(on) => onChange?.(app, key, on)}>
            {title}{fixed && onChange && <small>Only on the server, with <code>quarantine user</code></small>}
          </Check>
        );
      })}
      {!app.roles.length && <p>It has no roles.</p>}
    </fieldset>
  ));
}

// `off` keeps the focus where it is, which `disabled` would not.
function Check({ on, busy, off, onChange, children }: { on: boolean; busy: boolean; off: boolean; onChange(on: boolean): void; children: ReactNode }) {
  const box = useRef<HTMLInputElement>(null);
  const last = useRef(on);
  useLayoutEffect(() => {
    if (last.current !== on) settle(box.current!);
    last.current = on;
  }, [on]);
  return (
    <label className={`check ${busy ? 'busy' : ''}`}>
      <input type="checkbox" ref={box} checked={on} aria-disabled={off || undefined} aria-busy={busy || undefined} onChange={() => { if (!off) onChange(!on); }} />
      <span>{children}</span>
    </label>
  );
}
