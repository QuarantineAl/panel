'use client';
import { useState } from 'react';
import type { ServerState } from '../lib/view.ts';
import { Choices } from './Bar.tsx';
import { isBad, isCurrent } from './labels.ts';
import type { Link } from './useServers.ts';

type Named = Pick<ServerState, 'id' | 'environment' | 'domain'>;
const isUnique = (server: Named, servers: Named[]) => servers.filter(({ environment }) => environment === server.environment).length === 1;
export const keyOf = (server: Named, servers: Named[]) => (isUnique(server, servers) ? server.environment : server.id);
export const nameOf = (server: Named, servers: Named[]) => (isUnique(server, servers) ? server.environment : `${server.environment} (${server.domain})`);

// The chosen server is in the address (?server=dev), so it stays the same on
// the next page and after a reload.
export function useServerChoice<S extends Named>(servers: S[], wanted: string | undefined, whenNone?: S) {
  const [key, setKey] = useState(wanted);
  const server = servers.find((one) => key === keyOf(one, servers) || key === one.id) ?? whenNone;
  const choose = (next: string) => {
    setKey(next);
    history.replaceState(null, '', next ? `?server=${encodeURIComponent(next)}` : location.pathname);
  };
  return { server, choose, key: server ? keyOf(server, servers) : '' };
}

export function ServerChoices({ servers, link, value, onChange }: { servers: ServerState[]; link: Link; value: string; onChange(key: string): void }) {
  return (
    <Choices name="Server" value={value} onChange={onChange} choices={servers.map((one) => ({
      value: keyOf(one, servers), label: nameOf(one, servers),
      mark: link !== 'ok' || !isCurrent(one) ? 'gone' : one.components.some(isBad) ? 'bad' : 'good',
    }))} />
  );
}
