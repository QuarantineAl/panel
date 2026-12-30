'use client';
import { useEffect, useState } from 'react';
import type { StateView } from '../lib/view.ts';

const EVERY_MS = 5_000;
const SIGNED_OUT_MS = 60_000; // someone may sign in again in another tab

export type Link = 'ok' | 'lost' | 'signed-out';

// The latest state of all servers, asked for every 5 seconds while the page
// is visible, and the panel's time now.
export function useServers(initial: StateView): { state: StateView; now: number; link: Link } {
  const [state, setState] = useState(initial);
  const [now, setNow] = useState(() => Date.parse(initial.now));
  const [link, setLink] = useState<Link>('ok');

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let failures = 2; // Back may show an old page: the first answer decides
    let latest = { now: Date.parse(initial.now), at: performance.now() };
    let stopped = false;

    async function ask() {
      clearTimeout(timer);
      try {
        // A session that ended is a 401, or the login proxy's way to Zitadel.
        const reply = await fetch('/api/state', { redirect: 'manual', signal: AbortSignal.timeout(8_000), headers: { accept: 'application/json' } });
        if (stopped) return;
        if (reply.type === 'opaqueredirect' || reply.status === 401 || reply.status === 403) {
          setLink('signed-out');
          timer = setTimeout(ask, SIGNED_OUT_MS);
          return;
        }
        if (!reply.ok) throw new Error(`answered ${reply.status}`);
        const next: StateView = await reply.json();
        if (stopped) return;
        failures = 0;
        latest = { now: Date.parse(next.now), at: performance.now() };
        setState(next);
        setLink('ok');
      } catch {
        if (stopped) return;
        if (++failures >= 3) setLink('lost');
      }
      setNow(latest.now + performance.now() - latest.at);
      if (!document.hidden) timer = setTimeout(ask, EVERY_MS);
    }
    const onVisible = () => { if (document.hidden) clearTimeout(timer); else void ask(); };
    void ask();
    document.addEventListener('visibilitychange', onVisible);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [initial]);

  return { state, now, link };
}
