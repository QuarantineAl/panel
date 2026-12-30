import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { orgTitle } from '../lib/settings.ts';
import './globals.css';

export const generateMetadata = (): Metadata => ({ title: `${orgTitle()} platform`, robots: 'noindex' });
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Light or dark follows the browser until someone picks one.
  const theme = (await cookies()).get('theme')?.value;
  return (
    <html lang="en" data-theme={theme === 'dark' || theme === 'light' ? theme : undefined}>
      <body>{children}</body>
    </html>
  );
}
