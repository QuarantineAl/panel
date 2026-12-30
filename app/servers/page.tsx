import { headers } from 'next/headers';
import { Door } from '../../components/Door.tsx';
import { Servers } from '../../components/Servers.tsx';
import { getDb } from '../../lib/db.ts';
import { connection } from '../../lib/github.ts';
import { verifyAdmin } from '../../lib/identity.ts';
import { listServers } from '../../lib/servers.ts';
import { orgLogoUrl, orgTitle, panelUrl, wantedServer, type PageProps } from '../../lib/settings.ts';

export default async function ServersPage(props?: PageProps) {
  const who = await verifyAdmin((await headers()).get('authorization'));
  if (typeof who === 'string') return <Door reason={who} />;
  const now = new Date();
  const servers = (await listServers(getDb(), now)).map(({ id, environment, domain, reachable, lastSeenAt, report }) => ({
    id, environment, domain, reachable, access: report?.access ?? null, lastSeenAt: lastSeenAt?.toISOString() ?? null,
  }));
  const problem = (await props?.searchParams)?.github;
  return <Servers github={await connection(getDb())} problem={typeof problem === 'string' ? problem : undefined} servers={servers} now={now.toISOString()} panelUrl={panelUrl()} org={orgTitle()} logo={orgLogoUrl()} wanted={await wantedServer(props)} />;
}
