'use client';
import { useId, useState } from 'react';
import { changeComponent } from '../app/components/actions.ts';
import { mustTypeForComponent } from '../lib/confirm.ts';
import type { SettingsView } from '../lib/components.ts';
import { badSecret, seal, tidy } from '../lib/seal.ts';
import type { NodeView, ServerState } from '../lib/view.ts';
import { WhatComesAlong } from './ComponentChange.tsx';
import { Confirm } from './Confirm.tsx';
import { span } from './time.ts';
import { whyComponent } from './why.tsx';

type Secret = SettingsView['secrets'][number];
type Props = { server: ServerState; c: NodeView; read: SettingsView & { skew: number }; may: boolean; ready: boolean; now: number; refresh(): Promise<void> };

// An app's secrets: whether each has a value, and a field for a new one. No
// value ever comes back from the server.
export function Secrets(props: Props) {
  const { server, c, read, may, ready, now } = props;
  const [editing, setEditing] = useState<Secret | null>(null);
  if (editing) return <NewValue {...props} secret={editing} onClose={() => setEditing(null)} />;
  return (
    <section className="act">
      <h3>Secrets</h3>
      <p>Saved values can&apos;t be shown.</p>
      <ul className="secrets">
        {read.secrets.map((one) => (
          <li key={one.key}>
            <div><b>{one.title}</b><small>{one.set ? 'Set' : 'Not set'}{one.changedAt && `, changed here ${span(one.changedAt, now)} ago`}</small></div>
            {may && !read.problem && <button className="btn" disabled={!ready} onClick={() => setEditing(one)} aria-label={`${one.set ? 'Replace' : 'Set'} ${one.title}`}>{one.set ? 'Replace…' : 'Set…'}</button>}
          </li>
        ))}
      </ul>
      {read.problem && (
        <><p>{c.title} doesn&apos;t load its secrets file, so it would not get a value from here. Add this to its service in its compose file:</p>
          <pre tabIndex={0}>{`env_file:\n  - path: ../../../environments/\${QUARANTINE_ENV}/apps/${c.name}.env\n    required: false`}</pre></>
      )}
    </section>
  );
}

function NewValue({ server, c, read, refresh, secret, onClose }: Props & { secret: Secret; onClose(): void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [head, setHead] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { environment: env } = server;
  const prod = env === 'prod';
  const value = tidy(text);
  const wrong = badSecret(value);

  async function save(typed: string) {
    setBusy(true);
    setProblem(null);
    let refused: string | null = null;
    const sealed = await seal(read.recipient, { app: c.name, key: secret.key, environment: env }, value, Date.now() + read.skew).catch(() => null);
    if (!sealed) { setBusy(false); setProblem('not_encrypted'); return; }
    try {
      const asked = await changeComponent(server.id, { action: 'secret', app: c.name, version: '', expect: prod ? head ?? '' : '', data: { key: secret.key, sealed } }, typed);
      if ('refused' in asked) refused = asked.refused;
    } catch { refused = 'unconfirmed'; }
    await refresh();
    setBusy(false);
    if (refused) setProblem(refused); else onClose();
  }

  return (
    <section className="act">
      <Confirm type={mustTypeForComponent('secret', c.name, env, false)} busy={busy} focus={false} action={`Save on ${env}`}
        waiting={busy || wrong !== null || (prod && !head)} onConfirm={save} onCancel={onClose}>
        <h3>{secret.set ? 'Replace' : 'Set'} {secret.title}</h3>
        <div className="setting">
          <label htmlFor={id}>New value</label>
          <textarea id={id} className="field hidden-text" rows={2} value={text} onChange={(event) => setText(event.target.value)} autoFocus aria-describedby={`${id}-help`} aria-invalid={text !== '' && wrong !== null}
            autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" />
          <p id={`${id}-help`} className={text !== '' && wrong ? 'why' : ''}>{text !== '' && wrong ? wrong : secret.help || 'It can have more than one line.'}</p>
        </div>
        <p>Your browser encrypts it for {env}. Only {env} can open it. {c.title} restarts with the new value.</p>
        {prod && <WhatComesAlong server={server.id} env={env} onHead={setHead} />}
      </Confirm>
      {problem && <p className="why" role="alert">{whyComponent(problem)}</p>}
    </section>
  );
}
