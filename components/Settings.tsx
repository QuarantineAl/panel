'use client';
import { useEffect, useId, useState } from 'react';
import { changeComponent } from '../app/components/actions.ts';
import { misfit, shown, type Setting, type Values } from '../lib/componentSettings.ts';
import { mustTypeForComponent, usedBy } from '../lib/confirm.ts';
import type { NodeView, ServerState } from '../lib/view.ts';
import { blockedBy, WhatComesAlong } from './ComponentChange.tsx';
import { Confirm } from './Confirm.tsx';
import type { Job } from './useComponentChange.ts';
import { whyComponent } from './why.tsx';

type Props = { server: ServerState; current: boolean; c: NodeView; job: Job | null; refresh(): Promise<void> };
type Read = { settings: Setting[] } | { refused: string };

// What a component's catalog entry lets people set, and a form to change it.
export function Settings({ server, current, c, job, refresh }: Props) {
  const [read, setRead] = useState<Read | null>(null);
  const [editing, setEditing] = useState(false);
  const { id, environment: env } = server;
  // Read again when a change ends: it may have changed them.
  const change = job?.change;
  const ended = change ? `${change.id} ${change.result}` : '';
  useEffect(() => {
    let stopped = false;
    void (async () => {
      let answer: Read = { refused: 'no_answer' };
      try {
        const reply = await fetch(`/api/settings?${new URLSearchParams({ server: id, app: c.name })}`, { redirect: 'manual', signal: AbortSignal.timeout(25_000) });
        if (reply.ok) answer = await reply.json() as Read;
      } catch { /* said below */ }
      if (!stopped) setRead(answer);
    })();
    return () => { stopped = true; };
  }, [id, c.name, ended]);

  if (!read) return <section className="act"><h3>Settings</h3><p role="status">Reading them from {env}…</p></section>;
  if ('refused' in read) return <section className="act"><h3>Settings</h3><p className="why">They can&apos;t be read. {whyComponent(read.refused)}</p></section>;
  if (!read.settings.length) return null;
  if (editing) return <Form server={server} c={c} settings={read.settings} refresh={refresh} onClose={() => setEditing(false)} />;
  const may = server.access === 'manage' && job?.connected;
  return (
    <section className="act">
      <h3>Settings</h3>
      <dl className="set">
        {read.settings.map((one) => <div key={one.key}><dt>{one.title}</dt><dd>{shown(one, one.value)}</dd></div>)}
      </dl>
      {may ? <button className="btn" disabled={!current || blockedBy(server, job) !== null} onClick={() => setEditing(true)}>Change settings…</button>
        : job && <p>{job.connected ? <>To change them here, on the server as root: <code>quarantine panel access manage</code></> : <>To change them here, <a href="/servers#github">connect GitHub</a>.</>}</p>}
    </section>
  );
}

function Form({ server, c, settings, refresh, onClose }: { server: ServerState; c: NodeView; settings: Setting[]; refresh(): Promise<void>; onClose(): void }) {
  // Empty is the default.
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(settings.map(({ key, value }) => [key, value ?? ''])));
  const [head, setHead] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { id, environment: env } = server;
  const prod = env === 'prod';
  const changed = settings.filter(({ key, value }) => texts[key] !== (value ?? ''));
  const wrong = new Map(changed.map((one) => [one.key, texts[one.key] === '' ? null : misfit(one, texts[one.key])]));
  const restarts = changed.some((one) => one.restarts);
  const users = usedBy(c.name, server.components);

  async function save(typed: string) {
    setBusy(true);
    setProblem(null);
    const values: Values = Object.fromEntries(changed.map(({ key }) => [key, texts[key] === '' ? null : texts[key]]));
    let refused: string | null = null;
    try {
      const asked = await changeComponent(id, { action: 'set', app: c.name, version: '', expect: prod ? head ?? '' : '', data: { values } }, typed);
      if ('refused' in asked) refused = asked.refused;
    } catch { refused = 'unconfirmed'; }
    await refresh();
    setBusy(false);
    if (refused) setProblem(refused); else onClose();
  }

  return (
    <section className="act">
      <Confirm type={mustTypeForComponent('set', c.name, env, false)} busy={busy} focus={false} action={`Save on ${env}`}
        waiting={busy || !changed.length || [...wrong.values()].some((one) => one !== null) || (prod && !head)} onConfirm={save} onCancel={onClose}>
        <h3>Settings of {c.title}</h3>
        {settings.map((one, i) => (
          <Field key={one.key} setting={one} text={texts[one.key]} wrong={wrong.get(one.key) ?? null} focus={i === 0} onChange={(text) => setTexts((old) => ({ ...old, [one.key]: text }))} />
        ))}
        {restarts && (
          <p className="warn">Saving restarts {c.title}. {c.name === 'panel' ? 'This page is gone for a moment and comes back by itself.'
            : users.length > 0 ? `These use it, and may fail for a few seconds: ${users.map(({ title }) => title).join(', ')}.` : 'It is gone for a few seconds.'}</p>
        )}
        {prod && <WhatComesAlong server={id} env={env} onHead={setHead} />}
      </Confirm>
      {problem && <p className="why" role="alert">{whyComponent(problem)}</p>}
    </section>
  );
}

function Field({ setting, text, wrong, focus, onChange }: { setting: Setting; text: string; wrong: string | null; focus: boolean; onChange(text: string): void }) {
  const id = useId();
  const { type, title, help, options } = setting;
  const common = { id, className: 'field', autoFocus: focus, 'aria-describedby': `${id}-help`, 'aria-invalid': wrong !== null };
  const choices = type === 'switch' ? [{ value: 'true', title: 'On' }, { value: 'false', title: 'Off' }] : options;
  const byDefault = shown(setting, null);
  return (
    <div className="setting">
      <label htmlFor={id}>{title}</label>
      {type === 'choice' || type === 'switch' ? (
        <select {...common} value={text} onChange={(event) => onChange(event.target.value)}>
          <option value="">{byDefault}</option>
          {text !== '' && !choices.some(({ value }) => value === text) && <option value={text}>{text}</option>}
          {choices.map((one) => <option key={one.value} value={one.value}>{one.title}</option>)}
        </select>
      ) : (
        <input {...common} value={text} onChange={(event) => onChange(event.target.value)} placeholder={byDefault} inputMode={type === 'number' ? 'decimal' : undefined}
          autoComplete="off" autoCapitalize="off" spellCheck={false} />
      )}
      <p id={`${id}-help`} className={wrong ? 'why' : ''}>{wrong ?? help}</p>
    </div>
  );
}
