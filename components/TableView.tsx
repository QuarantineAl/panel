import { LABELS } from '../lib/state.ts';
import type { ServerState } from '../lib/view.ts';
import { Tile } from './icons.tsx';

export function TableView({ server, current, onSelect }: { server: ServerState; current: boolean; onSelect(name: string): void }) {
  const title = (name: string) => server.components.find((c) => c.name === name)?.title ?? name;
  return (
    <div className="tw" tabIndex={0} role="region" aria-label="Components as a table">
      <table>
        <thead><tr><th>Component</th><th>State</th><th>Address</th><th>Version</th><th>Needs</th></tr></thead>
        <tbody>
          {server.components.map((c) => (
            <tr key={c.name}>
              <td><button data-name={c.name} title={c.title} onClick={() => onSelect(c.name)}><Tile name={c.name} category={c.category} /><span className="nm">{c.title}</span></button></td>
              <td><span className={`pill ${current ? c.state : ''}`}>{LABELS[c.state]}</span></td>
              <td>{c.url && c.state !== 'off' && <a href={c.url} target="_blank" rel="noreferrer">{new URL(c.url).hostname}</a>}</td>
              <td>{c.version}</td>
              <td>{c.needs.map(title).join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
