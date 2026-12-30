import { headers } from 'next/headers';
import { Door } from '../components/Door.tsx';
import { Panel } from '../components/Panel.tsx';
import { getDb } from '../lib/db.ts';
import { verifyAdmin } from '../lib/identity.ts';
import { listServers } from '../lib/servers.ts';
import { orgLogoUrl, orgTitle } from '../lib/settings.ts';
import { stateView } from '../lib/view.ts';

export default async function Home() {
  const who = await verifyAdmin((await headers()).get('authorization'));
  if (typeof who === 'string') return <Door reason={who} />;
  const now = new Date();
  return <Panel initial={stateView(await listServers(getDb(), now), now)} org={orgTitle()} logo={orgLogoUrl()} />;
}
