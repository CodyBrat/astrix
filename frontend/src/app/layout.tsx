import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { Motion } from '@/components/Motion';
import { Header } from '@/components/Header';
import { GlassToaster } from '@/components/liquid-glass/glass-toast';
import { getCities, getCityEvents } from '@/lib/api';
import { toSearchItem } from '@/lib/catalog';
import { Footer } from '@/components/Footer';
import { site } from '@/data/site';
import { lexend } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: 'Astrix: tickets for films, gigs, matches and stand-up', template: '%s | Astrix' },
  description: site.description,
  alternates: { canonical: './' },
  openGraph: { type: 'website', siteName: site.name, locale: 'en_IN', images: ['/og.png'] },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: '#383b34',
  colorScheme: 'dark',
};

// Runs before first paint: hidden-until-revealed styles only apply when JS and motion are on.
const flags = `document.documentElement.classList.add('js');if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('motion')`;

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: site.name,
  url: site.url,
  description: site.description,
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  // the header's city picker and instant search, built once from the catalogue (cached)
  const cities = await getCities();
  const perCity = await Promise.all(cities.map(async (c) => ({ city: c, events: await getCityEvents(c.slug) })));
  const headerCities = perCity.map(({ city, events }) => ({ slug: city.slug, name: city.name, count: events.length }));
  const index = perCity.flatMap(({ city, events }) => events.map((e) => toSearchItem(e, city.slug)));

  return (
    <html lang="en-IN" className={`${lexend.variable} dark`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: flags }} />
      </head>
      <body>
        <a className="skip-link" href="#main">Skip to content</a>
        <div id="curtain" aria-hidden="true"><div className="curtain__panel" /></div>
        {/* both read the URL: inside Suspense so per-request pages (seat maps) can stream them */}
        <Suspense fallback={null}>
          <Header cities={headerCities} index={index} />
        </Suspense>
        <main id="main" tabIndex={-1}>{children}</main>
        <Footer />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
        <Suspense fallback={null}>
          <Motion />
        </Suspense>
        {/* Liquid Glass toasts: call toast() from anywhere */}
        <GlassToaster offset={20} />
      </body>
    </html>
  );
}
