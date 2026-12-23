import { Analytics } from '@/components/Analytics';
import { Providers } from '@/components/Providers';
import { site } from '@/lib/site';
import type { Metadata, Viewport } from 'next';
import NextTopLoader from 'nextjs-toploader';
import type { ReactNode } from 'react';
// Self-hosted variable fonts (no request to a third-party font CDN at build or run time)
import '@fontsource-variable/fraunces';
import '@fontsource-variable/inter';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: `${site.name}: ${site.tagline}`,
    template: `%s · ${site.name}`,
  },
  description: site.description,
};

export const viewport: Viewport = {
  themeColor: '#0a0b0d',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <NextTopLoader color="#cfaa62" height={3} showSpinner={false} />
        <Providers>{children}</Providers>
        <Analytics />
      </body>
    </html>
  );
}
