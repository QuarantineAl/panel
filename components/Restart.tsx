'use client';
import { useState } from 'react';
import { mustType, SWITCHES, usedBy } from '../lib/confirm.ts';
import type { NodeView, ServerState } from '../lib/view.ts';
import { Confirm } from './Confirm.tsx';
import { useChange } from './useChange.ts';
import { whyComponent } from './why.tsx';

const OP = 'app.restart';
const STANDS = ['off', 'unexpected', 'not-started']; // nothing that should run is there

// Restarts one app as it is. It goes straight to the server, not through git.
export function Restart({ server, current, c, changing }: { server: ServerState; current: boolean; c: NodeView; changing: boolean }) {
  const { busy, run } = useChange(server.id);
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState<string | null>(null); // a code, or 'done'
  if (!server.operations.includes(OP) || server.access !== 'manage' || !['', 'own', 'bucket'].includes(c.lock) || c.always_on || SWITCHES.includes(c.name) || STANDS.includes(c.state)) return null;

  const users = usedBy(c.name, server.components);
  const type = mustType(OP, { app: c.name }, server.environment);
  const asks = type !== null || users.length > 0;
  const waiting = busy !== null || changing || !current;
  async function restart(typed?: string) {
    setSaid(null);
    const outcome = await run('restart', OP, { app: c.name }, { typed });
    setAsking(false);
    setSaid(outcome.state === 'done' ? 'done' : outcome.code);
  }
  return (
    <div className="act">
      {asking ? (
        <Confirm type={type} busy={busy !== null} waiting={waiting} action={`Restart on ${server.environment}`} onConfirm={(typed) => void restart(typed)} onCancel={() => setAsking(false)}>
          <h3>Restart {c.title}</h3>
          <p>It is away for a moment, and comes back with the same version and its data.</p>
          {users.length > 0 && <p className="warn">{users.map(({ title }) => title).join(', ')} {users.length > 1 ? 'use' : 'uses'} it and may have errors until it is back.</p>}
        </Confirm>
      ) : (
        <div className="row"><button className="btn" disabled={waiting} aria-busy={busy !== null} onClick={() => { if (asks) { setSaid(null); setAsking(true); } else void restart(); }}>{busy ? 'Restarting…' : asks ? 'Restart…' : 'Restart'}</button></div>
      )}
      {said === 'done' ? <p className="after" role="status">Restarted. It may need a moment until it is up.</p> : said && <p className="why" role="alert">{whyComponent(said)}</p>}
    </div>
  );
}
