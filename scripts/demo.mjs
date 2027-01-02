// Two invented servers, as big as real ones.
import { OPERATIONS } from './fake-people.mjs';

const NEVER = '0001-01-01T00:00:00Z';
const started_at = '2026-12-01T08:00:00Z';
export const container = (service, over = {}) => ({ service, state: 'running', health: 'healthy', exit_code: 0, restart: 'unless-stopped', started_at, finished_at: NEVER, ...over });

// name, title, category, needs, sub-domain, summary, services
const ALL = [
  ['traefik', 'Traefik', 'entry', [], '', 'Receives every request and sends it to the right app.', ['traefik']],
  ['postgres', 'Postgres', 'shared', [], '', 'The database your apps share.', ['postgres']],
  ['zitadel', 'Zitadel', 'shared', ['postgres'], 'auth', 'Sign-in, people and roles.', ['zitadel-api', 'zitadel-login']],
  ['signoz', 'SigNoz', 'shared', [], 'signoz', 'Logs, traces and alerts.', ['signoz', 'clickhouse', 'migrator', 'ingester']],
  ['vpn', 'VPN', 'shared', [], '', 'A private way in for your devices.', ['vpn-gateway']],
  ['runner', 'CI runner', 'shared', [], '', 'Builds and deploys from GitHub.', ['runner']],
  ['website', 'Website', 'apps', [], 'www', 'The public website.', ['website']],
  ['billing', 'Billing', 'apps', ['postgres', 'zitadel', 'garage'], 'billing', 'Invoices and payments.', ['billing-api', 'billing-web', 'oauth2-proxy-billing']],
  ['portal', 'Client portal', 'apps', ['postgres', 'zitadel'], 'portal', 'Where clients follow their projects.', ['portal']],
  ['booking', 'Booking', 'apps', ['postgres', 'zitadel'], 'booking', 'Meeting rooms and visits.', ['booking']],
  ['uptime-kuma', 'Uptime Kuma', 'tools', ['zitadel'], 'status', 'Checks that your sites are up.', ['uptime-kuma', 'oauth2-proxy-uptime-kuma']],
  ['vaultwarden', 'Vaultwarden', 'tools', ['zitadel'], 'vault', 'The shared password vault.', ['vaultwarden']],
  ['n8n', 'n8n', 'tools', ['postgres', 'zitadel'], 'n8n', 'Automations between your tools.', ['n8n']],
  ['garage', 'Garage', 'shared', [], 's3', 'File storage for apps.', ['garage']],
  ['garage-ui', 'Garage UI', 'tools', ['garage', 'zitadel'], 'storage', 'Browse the files your apps store.', ['garage-ui']],
  ['notify', 'Notify', 'tools', ['postgres', 'zitadel'], 'notify', 'Notifications for all your apps.', ['notify-api', 'notify-worker', 'notify-admin']],
  ['listmonk', 'Listmonk', 'tools', ['postgres', 'zitadel'], 'campaigns', 'Newsletters and mailing lists.', ['listmonk']],
  ['searxng', 'SearXNG', 'tools', [], '', 'Private web search for apps that need it.', ['searxng']],
  ['portainer', 'Portainer', 'tools', [], 'portainer', 'A close look at every container.', ['portainer']],
];

export const SERVICES = Object.fromEntries(ALL.map((one) => [one[0], one[6]]));

export function demoServer(environment, domain, off, access = 'view') {
  return {
    schema: 1, environment, domain, core_version: '1.42.0', org_commit: '', changes: [], org_title: '', access, operations: OPERATIONS,
    host: { memory_total: 16.4e9, memory_available: 6.2e9, disk_total: 298e9, disk_available: 155e9 },
    components: ALL.map(([name, title, category, needs, subdomain, summary, services]) => {
      const wanted = !off.includes(name);
      return {
        name, title, summary, category, wanted, needs, services: wanted ? services : [], version: category === 'apps' ? environment : '', stopped: category === 'apps' && !wanted,
        lock: ['traefik', 'postgres', 'zitadel'].includes(name) ? 'always' : name === 'runner' ? 'platform' : name === 'vpn' && !wanted ? 'install' : category === 'apps' ? 'own' : name === 'garage' ? 'bucket' : '',
        default_version: category === 'tools' ? '2.4.0' : '', start_note: name === 'portainer' ? 'Open it right after it starts: the first visitor chooses its admin password.' : '',
        memory: { n8n: 300, vaultwarden: 70, listmonk: 50, searxng: 250, notify: 200, signoz: 1200, portainer: 80, 'uptime-kuma': 200 }[name] ?? 0, settings: ['postgres', 'signoz', 'billing'].includes(name), always_on: ['traefik', 'postgres', 'zitadel'].includes(name),
        url: subdomain ? `https://${subdomain}.${domain}` : '',
        interface_up: name === 'vpn' ? wanted : null,
        containers: wanted ? services.map((s) => container(s, s === 'migrator' ? { state: 'exited', health: '', restart: 'on-failure' } : {})) : [],
      };
    }),
  };
}
