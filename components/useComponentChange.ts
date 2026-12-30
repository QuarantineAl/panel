'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeView } from '../lib/components.ts';
import type { ServerState } from '../lib/view.ts';

const RUNNING_MS = 3_000;
const IDLE_MS = 15_000; // someone else may start one

export const COMPONENTS = 'deploy.pending'; // servers that know this take changes
export type Job = { connected: boolean; change: ChangeView | null };

// The newest change of this server: null until it is known.
export function useComponentChange(server: ServerState | undefined): { job: Job | null; refresh(): Promise<void> } {
  const id = server?.operations.includes(COMPONENTS) ? server.id : null;
  const [answer, setAnswer] = useState<{ id: string; job: Job } | null>(null);
  const ask = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (!id) return undefined;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let last = 0;
    async function read() {
      clearTimeout(timer);
      const mine = ++last;
      let next = IDLE_MS;
      try {
        const reply = await fetch(`/api/components?server=${id}`, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
        if (reply.ok) {
          const job = await reply.json() as Job;
          if (stopped || mine !== last) return;
          setAnswer({ id: id!, job });
          if (job.change && job.change.result === null) next = RUNNING_MS;
        }
      } catch { /* asked again below */ }
      if (!stopped && mine === last && !document.hidden) timer = setTimeout(read, next);
    }
    ask.current = read;
    const onVisible = () => { if (!document.hidden) void read(); };
    void read();
    document.addEventListener('visibilitychange', onVisible);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [id]);

  const refresh = useCallback(() => ask.current(), []);
  return { job: answer && answer.id === id ? answer.job : null, refresh };
}
