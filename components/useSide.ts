'use client';
import { useEffect, useRef, type RefObject } from 'react';
import { OUT, still } from './motion.ts';

// The panel at the side: `open` is what it shows, or null. On a small screen
// it covers the page, so the focus moves into it and back to `opener`.
export function useSide(page: RefObject<HTMLElement | null>, open: string | null, opener: (open: string) => string, close: () => void) {
  const before = useRef<string | null>(null);
  const latest = useRef({ opener, close });
  latest.current = { opener, close };
  useEffect(() => {
    const find = (query: string) => page.current?.querySelector<HTMLElement>(query);
    const covers = matchMedia('(max-width: 1279px)').matches;
    // On a phone nothing else can be seen, so nothing else can be reached.
    const phone = matchMedia('(max-width: 860px)');
    const rest = () => document.querySelectorAll('header.bar, main > :not(aside)').forEach((e) => e.toggleAttribute('inert', phone.matches && !!open));
    rest();
    phone.addEventListener('change', rest);
    if (open && covers) find('aside [data-close]')?.focus({ preventScroll: true });
    if (!open && before.current) find(latest.current.opener(CSS.escape(before.current)))?.focus({ preventScroll: true });
    if (open !== before.current && !still()) {
      find('aside .slide')?.animate([{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: OUT });
    }
    before.current = open;
    return () => phone.removeEventListener('change', rest);
  }, [open, page]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') latest.current.close(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
}
