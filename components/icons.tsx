import {
  AppWindow, Bell, ChartLine, CirclePlay, Container, Database, FolderOpen, HardDrive, HeartPulse, KeyRound, LayoutDashboard,
  Lock, Mail, RadioTower, Route, Search, Shield, Workflow, Wrench, type LucideIcon,
} from 'lucide-react';

const BY_NAME: Record<string, LucideIcon> = {
  traefik: Route, postgres: Database, zitadel: KeyRound, garage: HardDrive, 'garage-ui': FolderOpen, signoz: ChartLine,
  vpn: Shield, 'vpn-ui': Shield, runner: CirclePlay, n8n: Workflow, notify: Bell, listmonk: Mail, searxng: Search,
  'uptime-kuma': HeartPulse, vaultwarden: Lock, portainer: Container, panel: LayoutDashboard, 'panel-agent': RadioTower,
};

export function Tile({ name, category }: { name: string; category: string }) {
  const Icon = Object.hasOwn(BY_NAME, name) ? BY_NAME[name] : category === 'apps' ? AppWindow : Wrench;
  return <span className="tile"><Icon className="i" aria-hidden /></span>;
}
