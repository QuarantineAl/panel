// Draws how a component is connected: right-angled lines through the gaps
// between the boxes.
import type { NodeView } from '../lib/view.ts';
import { glow, OUT, still } from './motion.ts';

type Point = [number, number];
export type Box = { l: number; r: number; t: number; b: number; m: number };

// Where an element sits in the map. Unlike getBoundingClientRect, not
// disturbed by an animation that is running.
export function boxIn(map: HTMLElement, element: HTMLElement): Box {
  let l = 0;
  let t = 0;
  for (let e: HTMLElement | null = element; e && e !== map; ) {
    const parent = e.offsetParent as HTMLElement | null;
    l += e.offsetLeft + (parent && parent !== map ? parent.clientLeft : 0);
    t += e.offsetTop + (parent && parent !== map ? parent.clientTop : 0);
    e = parent;
  }
  const { offsetWidth: w, offsetHeight: h } = element;
  return { l, r: l + w, t, b: t + h, m: t + h / 2 };
}

// Everything the component talks to, and what talks to it.
export function relatedTo(id: string, components: NodeView[]): Set<string> {
  const on = components.filter(({ state }) => state !== 'off');
  const one = components.find(({ name }) => name === id);
  const related = new Set([id, ...(one?.needs ?? [])]);
  if (id === 'traefik') on.filter(({ url }) => url).forEach(({ name }) => related.add(name));
  else if (one?.url) related.add('traefik');
  on.filter(({ needs }) => needs.includes(id)).forEach(({ name }) => related.add(name));
  return related;
}

// A path with rounded corners.
export function trace(points: Point[], radius = 9): string {
  const p = points.filter((q, i) => !i || Math.abs(q[0] - points[i - 1][0]) + Math.abs(q[1] - points[i - 1][1]) > 0.5);
  const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let d = `M${p[0]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const r = Math.min(radius, far(a, b) / 2, far(b, c) / 2);
    const toward = (u: Point) => b.map((v, k) => +(v + ((u[k] - v) * r) / far(u, b)).toFixed(1));
    d += `L${toward(a)}Q${b} ${toward(c)}`;
  }
  return `${d}L${p.at(-1)}`;
}

type Drawing = {
  svg: SVGSVGElement;
  map: HTMLElement;
  nodes: Map<string, HTMLElement>;
  components: NodeView[];
  id: string | null;
  chosen: boolean; // selected, not only pointed at
  current: boolean;
  grow: boolean; // draw the lines on, and not just show them
  touch: boolean; // light up what they reach
};

export function drawLines({ svg, map, nodes, components, id, chosen, current, grow, touch }: Drawing) {
  svg.replaceChildren();
  const entry = nodes.get('traefik');
  if (!entry || getComputedStyle(svg).display === 'none') return;
  const at = (name: string) => boxIn(map, nodes.get(name)!);
  const byName = new Map(components.map((c) => [c.name, c]));
  const door = at('traefik');

  const add = (d: string, { flowing = false, drawn = true, color = '' } = {}) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.style.stroke = color;
    svg.append(path);
    if (still()) return;
    const length = path.getTotalLength();
    if (drawn && grow) {
      path.animate([{ strokeDasharray: `${length} ${length}`, strokeDashoffset: length }, { strokeDasharray: `${length} ${length}`, strokeDashoffset: 0 }], { duration: 280, easing: OUT });
    }
    if (!flowing) return;
    // A comet: a head, and a tail of smaller dots just behind it.
    [3.5, 2.8, 2.2, 1.6].forEach((r, i) => {
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', `${r}`);
      dot.style.offsetPath = `path("${d}")`;
      dot.style.offsetRotate = '0deg';
      svg.append(dot);
      const bright = 1 - i * 0.24;
      dot.animate([{ offsetDistance: '0%', opacity: 0 }, { opacity: bright, offset: 0.12 }, { opacity: bright, offset: 0.88 }, { offsetDistance: '100%', opacity: 0 }],
        { duration: Math.max(1100, length * 3.2), iterations: Infinity, delay: 240 + i * 26, fill: 'backwards' });
    });
  };

  add(`M58 ${door.m}L${door.l - 3} ${door.m}`, { flowing: current, drawn: false, color: current ? '' : 'var(--field)' });
  const one = id ? byName.get(id) : undefined;
  if (!one || !nodes.has(one.name) || !current || one.state === 'off') return;

  const on = components.filter((c) => c.state !== 'off' && c.name !== 'traefik' && nodes.has(c.name));
  const running = (c?: NodeView) => c?.state === 'running';
  const flows = (other?: NodeView) => chosen && running(one) && running(other);
  const shared = components.find((c) => c.category === 'shared' && c.state !== 'off' && nodes.has(c.name));
  const gutter = shared ? at(shared.name).l - 26 : 0; // left of the shared column
  const lane = door.r + 16; // right of Traefik
  const top = Math.min(...on.filter((c) => c.category !== 'shared').map((c) => at(c.name).t), door.m) - 10;

  const fromDoor = (c: NodeView): string => {
    const n = at(c.name);
    return c.category === 'shared'
      ? trace([[door.r, door.m], [lane, door.m], [lane, top], [gutter - 10, top], [gutter - 10, n.m], [n.l, n.m]])
      : trace([[door.r, door.m], [lane, door.m], [lane, n.t - 10], [n.l + 30, n.t - 10], [n.l + 30, n.t]]);
  };
  const between = (from: NodeView, to: NodeView): string => {
    const x = at(from.name);
    const y = at(to.name);
    if (from.category === 'shared') return trace([[x.l, x.m - 10], [gutter + 10, x.m - 10], [gutter + 10, y.m + 10], [y.l, y.m + 10]]);
    // What it needs is nearly always shared; anything else is met from below.
    if (to.category !== 'shared') return trace([[x.r - 30, x.b], [x.r - 30, x.b + 10], [y.l + 30, x.b + 10], [y.l + 30, y.b > x.b ? y.t : y.b]]);
    return trace([[x.r - 30, x.b], [x.r - 30, x.b + 10], [gutter, x.b + 10], [gutter, y.m], [y.l, y.m]]);
  };

  if (touch) {
    for (const name of relatedTo(one.name, components)) {
      if (name !== one.name && nodes.has(name) && byName.get(name)?.state !== 'off') glow(nodes.get(name)!, 'var(--accent)', grow ? 170 : 0);
    }
  }
  if (one.name === 'traefik') return on.filter(({ url }) => url).forEach((c) => add(fromDoor(c), { flowing: flows(c) }));
  if (one.url) add(fromDoor(one), { flowing: flows(byName.get('traefik')) });
  on.filter(({ name }) => one.needs.includes(name)).forEach((c) => add(between(one, c), { flowing: flows(c) }));
  on.filter(({ needs }) => needs.includes(one.name)).forEach((c) => add(between(c, one), { flowing: flows(c) }));
}
