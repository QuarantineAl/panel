'use client';
import { Moon, Sun } from 'lucide-react';
import Link from 'next/link';
import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { glide, MOVE, morph } from './motion.ts';

const PAGES = [['map', 'Map', '/'], ['people', 'People', '/people'], ['programs', 'Programs', '/programs'], ['history', 'History', '/history'], ['servers', 'Servers', '/servers']] as const;
type BarProps = { org: string; logo: string | null; here: (typeof PAGES)[number][0]; server?: string; children?: ReactNode };

export function Bar({ org, logo, here, server, children }: BarProps) {
  const query = server ? `?server=${encodeURIComponent(server)}` : '';
  // The new colors spread from the button.
  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    const root = document.documentElement;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    const dark = getComputedStyle(root).colorScheme === 'dark'
      || (!root.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    const theme = dark ? 'light' : 'dark';
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    morph('theme', () => { root.dataset.theme = theme; }, {
      ready: () => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
        { duration: 480, easing: MOVE, fill: 'both', pseudoElement: '::view-transition-new(root)' }),
    });
    document.cookie = `theme=${theme}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <header className="bar">
      <Link className="org" href={`/${query}`}>
        {logo ? <img src={logo} alt="" height={28} /> : <Mark />}
        <span>{org}</span>
      </Link>
      <nav aria-label="Pages">
        {PAGES.map(([page, label, href]) => <Link key={page} href={`${href}${query}`} aria-current={page === here ? 'page' : undefined}>{label}</Link>)}
      </nav>
      {children}
      <button className="icon-btn" onClick={toggle} aria-label="Switch between light and dark">
        <Moon className="i only-light" aria-hidden /><Sun className="i only-dark" aria-hidden />
      </button>
    </header>
  );
}

const Mark = () => (
  <svg viewBox="0 0 32 32" width={28} height={28} aria-hidden="true">
    <path d="M20 28H10a6 6 0 0 1-6-6V10a6 6 0 0 1 6-6h12a6 6 0 0 1 6 6v10" fill="none" stroke="var(--ink)" strokeWidth="3" />
    <rect x="10" y="10" width="8" height="8" fill="var(--accent)" />
    <path d="M18 18L29 29" stroke="var(--ink)" strokeWidth="3" strokeLinecap="square" />
  </svg>
);

type Choice = { value: string; label: string; mark?: 'good' | 'bad' | 'gone' };
const MARKS = { good: 'fine', bad: 'needs attention', gone: 'not reachable' };

// A row of buttons, one pressed. The highlight slides to the new one.
export function Choices({ name, choices, value, onChange }: { name: string; choices: Choice[]; value: string; onChange(value: string): void }) {
  const group = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const last = useRef<number | null>(null);
  const shape = choices.map(({ value, label, mark }) => [value, label, mark]).join();
  useLayoutEffect(() => {
    const place = () => {
      const on = group.current!.querySelector<HTMLElement>('[aria-pressed=true]');
      if (!on) return;
      thumb.current!.style.width = `${on.offsetWidth}px`;
      thumb.current!.style.left = `${on.offsetLeft}px`;
      if (last.current !== null) glide(thumb.current!, last.current - on.offsetLeft, 0, 220);
      last.current = on.offsetLeft;
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(group.current!);
    return () => watch.disconnect();
  }, [value, shape]);
  return (
    <div className="seg" role="group" aria-label={name} ref={group}>
      <span className="thumb" ref={thumb} />
      {choices.map((choice) => (
        <button key={choice.value} aria-pressed={choice.value === value} onClick={() => onChange(choice.value)}>
          {choice.mark && <span className={`dot ${choice.mark}`} />}
          {choice.label}
          {choice.mark && <span className="vh">, {MARKS[choice.mark]}</span>}
        </button>
      ))}
    </div>
  );
}
