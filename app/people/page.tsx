import { headers } from 'next/headers';
import { Door } from '../../components/Door.tsx';
import { People } from '../../components/People.tsx';
import { getDb } from '../../lib/db.ts';
import { verifyAdmin } from '../../lib/identity.ts';
import { listServers } from '../../lib/servers.ts';
import { orgLogoUrl, orgTitle, wantedServer, type PageProps } from '../../lib/settings.ts';
import { stateView } from '../../lib/view.ts';

export default async function PeoplePage(props?: PageProps) {
  const who = await verifyAdmin((await headers()).get('authorization'));
  if (typeof who === 'string') return <Door reason={who} />;
  const now = new Date();
  return <People initial={stateView(await listServers(getDb(), now), now)} org={orgTitle()} logo={orgLogoUrl()} wanted={await wantedServer(props)} />;
}
