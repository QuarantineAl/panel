'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Person } from '../lib/messages.ts';
import type { Group, PeopleView, Refused, SetupView } from '../lib/people.ts';

async function post<T>(body: object, signal?: AbortSignal): Promise<T | Refused> {
  try {
    const reply = await fetch('/api/people', {
      method: 'POST', body: JSON.stringify(body), redirect: 'manual', headers: { 'content-type': 'application/json' },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(50_000)]) : AbortSignal.timeout(50_000),
    });
    if (reply.type === 'opaqueredirect' || reply.status === 401) return { refused: 'no-login' };
    if (reply.status === 403) return { refused: 'no-role' };
    return reply.ok ? await reply.json() : { refused: 'no_answer' };
  } catch { return { refused: 'no_answer' }; }
}

// The people of one server that the page shows: a page at a time, by group
// and search. Never kept: a reload asks the server again.
// While the server is silent nothing is read; once it is back, everything is.
export function usePeople(server: string, group: Group, search: string, silent: boolean) {
  const [people, setPeople] = useState<Person[] | null>(null); // null: being read
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0); // where the next page starts on the server
  const [unknown, setUnknown] = useState<ReadonlySet<string>>(new Set()); // who could not be read again after a change
  const [refused, setRefused] = useState<string | null>(null);
  const [setup, setSetup] = useState<SetupView | null>(null);
  const [counts, setCounts] = useState<Partial<Record<Group, number>>>({});
  const [again, setAgain] = useState(0);
  const [more, setMore] = useState(false); // the next page is being read
  const hasSetup = useRef(false);
  const latest = useRef({ group, search });
  latest.current = { group, search };

  useEffect(() => {
    if (silent) return;
    const stop = new AbortController();
    setPeople(null);
    setRefused(null);
    const timer = setTimeout(async () => {
      const list = await post<PeopleView>({ server, group, search, offset: 0 }, stop.signal);
      if (stop.signal.aborted) return;
      if ('refused' in list) return setRefused(list.refused);
      setPeople(list.people);
      setOffset(list.people.length);
      setUnknown(new Set());
      setTotal(list.total);
      if (!search) setCounts((old) => ({ ...old, [group]: list.total }));
      if (hasSetup.current) return;
      // After the list, because the server answers one thing at a time.
      const next = await post<SetupView>({ server, setup: true });
      if (stop.signal.aborted && !('apps' in next)) return;
      hasSetup.current = 'apps' in next && next.apps !== null;
      setSetup('refused' in next ? { apps: null, signup: null } : next);
    }, search ? 300 : 0);
    return () => { stop.abort(); clearTimeout(timer); };
  }, [server, group, search, again, silent]);

  const showMore = async () => {
    if (!people || more) return;
    setMore(true);
    const list = await post<PeopleView>({ server, group, search, offset });
    setMore(false);
    if (latest.current.group !== group || latest.current.search !== search) return;
    if ('refused' in list) return setRefused(list.refused);
    setOffset(list.people.length ? offset + list.people.length : list.total);
    // Someone new above moves everyone down by one: no one twice.
    setPeople((old) => old && [...old, ...list.people.filter((p) => !old.some((o) => o.user_id === p.user_id))]);
    setTotal(list.total);
  };

  // Reads one person again. False when that did not work: then nobody knows.
  // `isNew` puts them on top of the team's list.
  const reread = useCallback(async (who: { user_id: string; email: string; team: boolean }, isNew = false): Promise<boolean> => {
    const list = await post<PeopleView>({ server, group: who.team ? 'team' : 'apps', search: who.email, offset: 0 });
    const read = !('refused' in list);
    setUnknown((old) => { const next = new Set(old); if (read) next.delete(who.user_id); else next.add(who.user_id); return next; });
    if (!read) return false;
    const now = list.people.find((p) => p.user_id === who.user_id);
    setPeople((old) => {
      if (!old) return old;
      if (!now) return old.filter((p) => p.user_id !== who.user_id);
      if (old.some((p) => p.user_id === now.user_id)) return old.map((p) => (p.user_id === now.user_id ? now : p));
      return isNew && latest.current.group === 'team' ? [now, ...old] : old;
    });
    return true;
  }, [server]);

  // Not known is better than what it was before.
  const rereadSignup = async () => {
    const next = await post<SetupView>({ server, setup: true });
    setSetup((old) => ({ apps: old?.apps ?? null, signup: 'refused' in next ? null : next.signup }));
  };

  // The server said they are gone.
  const forget = (id: string) => {
    setPeople((old) => old && old.filter((p) => p.user_id !== id));
    setOffset((n) => Math.max(0, n - 1)); // everyone after them moved up
  };

  return {
    people, total, unknown, refused, setup, counts, more, hasMore: offset < total, showMore, reread, rereadSignup, forget, setSetup,
    count: (by: number) => { setTotal((n) => n + by); setCounts((old) => ({ ...old, team: old.team === undefined ? undefined : old.team + by })); },
    reload: () => setAgain((n) => n + 1),
  };
}
