'use client';
import { DatabaseBackup, Globe } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { NodeView, ServerState } from '../lib/view.ts';
import { Tile } from './icons.tsx';
import { isBad, SHORT } from './labels.ts';
import { boxIn, drawLines, relatedTo, type Box } from './lines.ts';
import { glide, glow, OUT, ring, still } from './motion.ts';

type Props = { server: ServerState; current: boolean; opening: boolean; selected: string | null; onSelect(name: string | null): void; noBackups?(): void };

// The server as a sealed box, with Traefik in its one opening.
export function ServerMap({ server, current, opening, selected, onSelect, noBackups }: Props) {
  const map = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const places = useRef(new Map<string, Box>());
  const [pointed, setPointed] = useState<string | null>(null);

  const { components } = server;
  const id = pointed ?? selected;
  const related = id && current ? relatedTo(id, components) : null;
  const placeOf = (c: NodeView) => (c.state === 'off' && c.category !== 'entry' ? 'off' : c.category);
  const layout = [server.id, ...components.map((c) => `${c.name}:${placeOf(c)}`)].join();
  const look = [layout, id, id === selected, current, ...components.map((c) => c.state)].join();

  // Boxes that moved glide to their new place, new ones fade in.
  useLayoutEffect(() => {
    const old = places.current;
    places.current = new Map([...nodes.current].map(([name, element]) => [name, boxIn(map.current!, element)]));
    if (still() || !old.size) return; // the first time, the styles let them in
    let n = 0;
    for (const [name, box] of places.current) {
      const from = old.get(name);
      const element = nodes.current.get(name)!;
      if (from) glide(element, from.l - box.l, from.t - box.t);
      else {
        element.animate([{ opacity: 0, transform: 'translateY(8px) scale(.97)' }, { opacity: 1, transform: 'none' }],
          { duration: 240, delay: Math.min(170, 48 * Math.sqrt(n++)), easing: OUT, fill: 'backwards' });
      }
    }
  }, [layout]);

  // A component that fails or recovers says so once.
  const known = useRef<{ id: string; states: Map<string, NodeView['state']> } | null>(null);
  const states = components.map((c) => c.state).join();
  useEffect(() => {
    const before = known.current;
    known.current = current ? { id: server.id, states: new Map(components.map((c) => [c.name, c.state])) } : null;
    if (!current || before?.id !== server.id) return;
    for (const c of components) {
      const was = before.states.get(c.name);
      const box = nodes.current.get(c.name);
      if (!box || was === undefined || was === c.state) continue;
      if (isBad(c)) ring(box, c.state === 'unexpected' ? 'var(--warning)' : 'var(--danger)', { times: 2 });
      else if (c.state === 'running') {
        ring(box, 'var(--success)');
        if (!still()) box.querySelector('.tile')!.animate([{ transform: 'none' }, { transform: 'scale(1.18)', offset: 0.35 }, { transform: 'none' }], { duration: 420, easing: OUT });
      }
    }
  }, [server.id, current, states]);

  // Every report that arrives passes over the map as a wave of light, from
  // Traefik outward: these are the components the server just vouched for.
  const heard = useRef({ id: server.id, at: server.reportedAt });
  useEffect(() => {
    const before = heard.current;
    heard.current = { id: server.id, at: server.reportedAt };
    if (!current || id || opening || still() || before.id !== server.id || before.at === server.reportedAt) return;
    const door = places.current.get('traefik');
    if (!door) return;
    for (const c of components) {
      const box = places.current.get(c.name);
      if (c.state === 'running' && box) glow(nodes.current.get(c.name)!, 'var(--success)', Math.hypot(box.l - door.l, box.m - door.m) * 0.6, 0.4);
    }
  }, [server.id, server.reportedAt]);

  const drawn = useRef<{ id: string | null; chosen: boolean }>({ id: null, chosen: false });
  useLayoutEffect(() => {
    const draw = () => {
      const chosen = id !== null && id === selected;
      const { current: last } = drawn;
      drawLines({ svg: svg.current!, map: map.current!, nodes: nodes.current, components, id, chosen, current, grow: last.id !== id, touch: chosen && !(last.chosen && last.id === id) });
      drawn.current = { id, chosen };
    };
    draw();
    let first = true; // observing calls once right away
    const watch = new ResizeObserver(() => {
      if (first) { first = false; return; }
      places.current = new Map([...nodes.current].map(([name, element]) => [name, boxIn(map.current!, element)]));
      draw();
    });
    watch.observe(map.current!);
    return () => watch.disconnect();
    // `look` holds everything the lines depend on; a report every 10 seconds
    // must not draw them again.
  }, [look]);

  // Arriving, the first boxes are far apart in time and the last ones close.
  let place = 0;
  const node = (c: NodeView) => (
    <button key={c.name} style={{ '--in': `${Math.round(120 + 75 * Math.sqrt(place++))}ms` } as CSSProperties} data-node={c.name} data-s={c.state} title={c.title.length > 16 ? c.title : undefined} aria-pressed={selected === c.name}
      className={['node', selected === c.name && 'sel', related?.has(c.name) && 'rel'].filter(Boolean).join(' ')}
      ref={(element) => { if (element) nodes.current.set(c.name, element); return () => { nodes.current.delete(c.name); }; }}
      onClick={() => onSelect(selected === c.name ? null : c.name)}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setPointed(c.name); }}
      onPointerLeave={() => setPointed(null)}>
      <Tile name={c.name} category={c.category} />
      <span className="txt"><span className="nm">{c.title}</span>{' '}<span className="st">{SHORT[c.state]}</span></span>
    </button>
  );
  const group = (title: string, place: string, className = 'cells') => {
    const members = components.filter((c) => placeOf(c) === place);
    return members.length > 0 && <div className={place === 'off' ? 'group tray' : 'group'}><h2 className="gt">{title}</h2><div className={className}>{members.map(node)}</div></div>;
  };

  return (
    <div className={['map', related && 'focus', opening && 'opening'].filter(Boolean).join(' ')} ref={map}>
      <svg className="lines" ref={svg} aria-hidden="true" />
      <div className="outside"><Globe className="i" aria-hidden />Internet</div>
      <div className="wall">
        {opening && <svg className="draw" aria-hidden="true"><rect pathLength={1} /></svg>}
        <span className="addr">{server.domain}</span>
        {noBackups && <button className="nobackup" onClick={noBackups}><DatabaseBackup className="i" aria-hidden />No backups</button>}
        <div className="gate">{components.filter((c) => c.category === 'entry').map(node)}</div>
        <div className="inside">
          <div>{group('Your apps', 'apps')}{group('Tools', 'tools')}{group('Off, ready to turn on', 'off')}</div>
          <div>{group('Shared by all', 'shared', 'stack')}</div>
        </div>
      </div>
    </div>
  );
}
