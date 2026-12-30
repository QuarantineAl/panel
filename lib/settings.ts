// The panel's own settings, from its environment.
export const panelUrl = () => (process.env.PANEL_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const orgTitle = () => process.env.PANEL_ORG_TITLE || new URL(panelUrl()).hostname.replace(/^panel\./, '');
export function orgLogoUrl(): string | null {
  const url = URL.parse(process.env.PANEL_ORG_LOGO_URL ?? '');
  return url?.protocol === 'https:' ? url.href : null;
}
