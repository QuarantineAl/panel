import status from '../../scripts/fixtures/status.json';
import { reportSchema, type Component, type Container, type Report } from '../../lib/report.ts';

// A fresh copy of the example report, to change as a test needs.
export const report = (): Report => reportSchema.parse(structuredClone(status));

export const NOW = new Date('2026-12-30T12:00:00Z');
export const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000).toISOString();

export const container = (over: Partial<Container> = {}): Container => ({
  service: 'web', state: 'running', health: '', exit_code: 0, restart: 'unless-stopped',
  started_at: ago(3600), finished_at: '0001-01-01T00:00:00Z', ...over,
});

export const component = (containers: Container[], over: Partial<Component> = {}): Component => ({
  name: 'shop', title: 'Shop', summary: '', category: 'apps', wanted: true, always_on: false, version: '', url: '',
  needs: [], services: containers.map((c) => c.service), interface_up: null, containers, lock: '', default_version: '', start_note: '', memory: 0, settings: false, ...over,
});
