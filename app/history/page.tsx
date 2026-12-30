import { headers } from 'next/headers';
import { Door } from '../../components/Door.tsx';
import { History } from '../../components/History.tsx';
import { getDb } from '../../lib/db.ts';
import { HISTORY_PAGE, listHistory } from '../../lib/history.ts';
import { verifyAdmin } from '../../lib/identity.ts';
import { listServers } from '../../lib/servers.ts';
import { orgLogoUrl, orgTitle, wantedServer, type PageProps } from '../../lib/settings.ts';
import { historyView } from '../../lib/view.ts';

export default async function HistoryPage(props?: PageProps) {
  const who = await verifyAdmin((await headers()).get('authorization'));
  if (typeof who === 'string') return <Door reason={who} />;
  const now = new Date();
  const servers = (await listServers(getDb(), now)).map(({ id, environment, domain }) => ({ id, environment, domain }));
  const wanted = await wantedServer(props);
  const server = servers.find((one) => one.id === wanted) ?? servers.filter((one) => one.environment === wanted).at(0);
  const entries = historyView(await listHistory(getDb(), { server: server?.id, limit: HISTORY_PAGE }));
  return <History servers={servers} initial={entries} pageSize={HISTORY_PAGE} now={now.toISOString()} org={orgTitle()} logo={orgLogoUrl()} wanted={server && wanted} />;
}
