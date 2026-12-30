import { headers } from 'next/headers';
import { Door } from '../../components/Door.tsx';
import { Servers } from '../../components/Servers.tsx';
import { getDb } from '../../lib/db.ts';
import { verifyAdmin } from '../../lib/identity.ts';
import { listServers } from '../../lib/servers.ts';
import { orgLogoUrl, orgTitle, panelUrl, wantedServer, type PageProps } from '../../lib/settings.ts';

export default async function ServersPage(props?: PageProps) {
  const who = await verifyAdmin((await headers()).get('authorization'));
  if (typeof who === 'string') return <Door reason={who} />;
  const now = new Date();
  const servers = (await listServers(getDb(), now)).map(({ id, environment, domain, reachable, lastSeenAt }) => ({
    id, environment, domain, reachable, lastSeenAt: lastSeenAt?.toISOString() ?? null,
  }));
  return <Servers servers={servers} now={now.toISOString()} panelUrl={panelUrl()} org={orgTitle()} logo={orgLogoUrl()} wanted={await wantedServer(props)} />;
}
