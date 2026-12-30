// The panel's own settings, from its environment.
export const panelUrl = () => (process.env.PANEL_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const orgTitle = () => process.env.PANEL_ORG_TITLE || new URL(panelUrl()).hostname.replace(/^panel\./, '');
export const githubSite = () => process.env.GITHUB_SITE ?? 'https://github.com';
export function orgLogoUrl(): string | null {
  const url = URL.parse(process.env.PANEL_ORG_LOGO_URL ?? '');
  return url?.protocol === 'https:' ? url.href : null;
}

// The server named in a page's address: ?server=dev
export type PageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };
export async function wantedServer(props?: PageProps): Promise<string | undefined> {
  const server = (await props?.searchParams)?.server;
  return typeof server === 'string' ? server.slice(0, 100) : undefined;
}
