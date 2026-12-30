'use client';
import { useId, useState, type ReactNode } from 'react';

type Props = {
  children: ReactNode; // what will happen
  type: string | null; // what must be typed first
  action: string;
  danger?: boolean;
  busy: boolean;
  waiting: boolean; // it can't start yet, or another change runs
  focus?: boolean; // false when a field above has it
  onConfirm(typed: string): void;
  onCancel(): void;
};

// Asks once more, in place. With `type`, only for someone who typed that.
export function Confirm({ children, type, action, danger = false, busy, waiting, focus = true, onConfirm, onCancel }: Props) {
  const [typed, setTyped] = useState('');
  const id = useId();
  const ready = type === null || typed.trim().toLowerCase() === type.toLowerCase();
  return (
    <form className="sure" onSubmit={(event) => { event.preventDefault(); if (ready && !waiting) onConfirm(typed); }}>
      {children}
      {type !== null && (
        <label htmlFor={id}>Type <b>{type}</b> to confirm
          <input id={id} className="field" value={typed} onChange={(event) => setTyped(event.target.value)} autoFocus={focus} autoComplete="off" autoCapitalize="off" spellCheck={false} />
        </label>
      )}
      <div className="row">
        <button className={`btn ${danger ? 'danger' : 'main'}`} disabled={!ready || waiting} aria-busy={busy}>{busy ? 'Working…' : action}</button>
        <button className="btn" type="button" autoFocus={focus && type === null} onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
