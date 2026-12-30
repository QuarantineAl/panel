'use client';
import { Moon, Sun } from 'lucide-react';
import Link from 'next/link';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { glide } from './motion.ts';

export function Bar({ org, logo, children }: { org: string; logo: string | null; children?: ReactNode }) {
  const toggle = () => {
    const root = document.documentElement;
    const dark = getComputedStyle(root).colorScheme === 'dark'
      || (!root.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    root.dataset.theme = dark ? 'light' : 'dark';
    document.cookie = `theme=${root.dataset.theme}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <header className="bar">
      <Link className="org" href="/">
        {logo ? <img src={logo} alt="" height={28} /> : <Mark />}
        <span>{org}</span>
      </Link>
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
