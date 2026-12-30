'use client';
import { Globe } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { NodeView, ServerState } from '../lib/view.ts';
import { Tile } from './icons.tsx';
import { SHORT } from './labels.ts';
import { boxIn, drawLines, relatedTo, type Box } from './lines.ts';
import { glide, OUT, still } from './motion.ts';

type Props = { server: ServerState; current: boolean; selected: string | null; onSelect(name: string | null): void };

// The server as a sealed box, with Traefik in its one opening.
export function ServerMap({ server, current, selected, onSelect }: Props) {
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
    if (still()) return;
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

  useLayoutEffect(() => {
    const draw = () => drawLines({ svg: svg.current!, map: map.current!, nodes: nodes.current, components, id, chosen: id === selected, current });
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

  const node = (c: NodeView) => (
    <button key={c.name} data-node={c.name} data-s={c.state} title={c.title.length > 16 ? c.title : undefined} aria-pressed={selected === c.name}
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
    <div className={related ? 'map focus' : 'map'} ref={map}>
      <svg className="lines" ref={svg} aria-hidden="true" />
      <div className="outside"><Globe className="i" aria-hidden />Internet</div>
      <div className="wall">
        <span className="addr">{server.domain}</span>
        <div className="gate">{components.filter((c) => c.category === 'entry').map(node)}</div>
        <div className="inside">
          <div>{group('Your apps', 'apps')}{group('Tools', 'tools')}{group('Off, ready to turn on', 'off')}</div>
          <div>{group('Shared by all', 'shared', 'stack')}</div>
        </div>
      </div>
    </div>
  );
}
