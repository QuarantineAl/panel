'use client';
import { useEffect, useRef, useState } from 'react';
import { change } from '../app/people/actions.ts';
import type { ChangeState } from '../lib/operations.ts';

const EVERY_MS = 1_000;
const GIVE_UP_MS = 170_000; // the panel itself gives up after 160 s

export type Outcome = { state: 'done'; result: any } | { state: 'refused' | 'unconfirmed'; code: string };
export type Run = (label: string, op: string, args: object, more?: { typed?: string; after?(outcome: Outcome): Promise<unknown> }) => Promise<Outcome>;

// One change at a time. `busy` is the label of the one that runs, until its
// `after` is over too: that reads the server again, so the page never shows
// something as changed before it is.
export function useChange(serverId: string): { busy: string | null; run: Run } {
  const [busy, setBusy] = useState<string | null>(null);
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);

  async function follow(id: string): Promise<Outcome> {
    const started = performance.now();
    while (performance.now() - started < GIVE_UP_MS && !gone.current) {
      await new Promise((resolve) => setTimeout(resolve, EVERY_MS));
      try {
        const reply = await fetch(`/api/changes/${id}`, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
        if (reply.type === 'opaqueredirect' || reply.status === 401) return { state: 'unconfirmed', code: 'no-login' };
        if (!reply.ok) continue;
        const { state, code = 'internal', result } = await reply.json() as ChangeState;
        if (state === 'done') return { state, result };
        if (state !== 'waiting') return { state, code };
      } catch { /* the connection may come back */ }
    }
    return { state: 'unconfirmed', code: 'unconfirmed' };
  }

  return {
    busy,
    async run(label, op, args, { typed, after } = {}) {
      setBusy(label);
      let outcome: Outcome;
      try {
        const asked = await change(serverId, op, args, typed);
        outcome = 'refused' in asked ? { state: 'refused', code: asked.refused } : await follow(asked.id);
      } catch {
        // The answer to the request itself got lost.
        outcome = { state: 'unconfirmed', code: 'unconfirmed' };
      }
      await after?.(outcome);
      setBusy(null);
      return outcome;
    },
  };
}
