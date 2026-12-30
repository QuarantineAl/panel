// The page's few animations. All of them stop with "reduce motion".
export const OUT = 'cubic-bezier(.23,1,.32,1)';
export const MOVE = 'cubic-bezier(.77,0,.175,1)';

export const still = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;

// The element is already in its new place: let it arrive there from (dx, dy).
export function glide(element: HTMLElement, dx: number, dy: number, duration = 290) {
  if (still() || (!dx && !dy)) return;
  element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration, easing: MOVE });
}
