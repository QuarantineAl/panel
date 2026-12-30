// The page's few animations. All of them stop with "reduce motion".
export const OUT = 'cubic-bezier(.23,1,.32,1)';
export const MOVE = 'cubic-bezier(.77,0,.175,1)';

export const still = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;

// The element is already in its new place: let it arrive there from (dx, dy).
export function glide(element: HTMLElement, dx: number, dy: number, duration = 290) {
  if (still() || (!dx && !dy)) return;
  element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration, easing: MOVE });
}

// A ring that spreads from a box: something just happened here.
export function ring(box: HTMLElement, color: string, { delay = 0, times = 1 } = {}) {
  if (still()) return;
  box.animate([{ opacity: 0.9, transform: 'none', borderColor: color }, { opacity: 0, transform: 'scale(1.09, 1.3)', borderColor: color }],
    { duration: 700, delay, iterations: times, easing: OUT, pseudoElement: '::after' });
}

// A soft light on a box's edge, there and gone.
export function glow(box: HTMLElement, color: string, delay = 0, strength = 0.75) {
  if (still()) return;
  box.animate([{ opacity: 0, borderColor: color }, { opacity: strength, offset: 0.3, borderColor: color }, { opacity: 0, borderColor: color }],
    { duration: 520, delay, easing: 'ease', pseudoElement: '::after' });
}

// New text rises into the place of the old.
export function rise(element: HTMLElement) {
  if (still()) return;
  element.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: OUT });
}

// Changes the page with one browser transition (`kind` picks its styles), or
// at once where that is not wanted or not possible.
export function morph(kind: string, change: () => void, { ready = () => {}, done = () => {} } = {}) {
  if (still() || !document.startViewTransition) return change();
  const root = document.documentElement;
  root.dataset.vt = kind;
  const transition = document.startViewTransition(change);
  transition.ready.then(ready, () => {}); // skipped: the change itself still happened
  transition.finished.then(done, done);
}

// A row that is leaving: it folds, and the rows below close the gap.
export async function fold(element: HTMLElement | null | undefined) {
  if (!element || still()) return;
  const height = `${element.offsetHeight}px`;
  await element.animate([{ height, opacity: 1, overflow: 'clip' }, { height: '0', opacity: 0, overflow: 'clip' }],
    { duration: 220, easing: OUT, fill: 'forwards' }).finished.catch(() => {});
}

// What the server just confirmed settles into its place.
export function settle(element: HTMLElement) {
  if (still()) return;
  element.animate([{ transform: 'scale(.82)' }, { transform: 'none' }], { duration: 220, easing: OUT });
}
