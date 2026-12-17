/*
 * Every visible string on the marketing pages lives here.
 *
 * Assumptions (placeholder: true), mirrored in DESIGN.md:
 * - url: https://astrix.in is a placeholder production domain.
 * - Facts below (8 minute hold, ₹30 fee, one entry per ticket, refund on a lost seat) are the
 *   backend's configured behaviour, not marketing claims. Change them together with backend/.env.
 */

export const site = {
  name: 'Astrix',
  // placeholder: true. Set SITE_URL to the real domain at deploy; canonical, OG and sitemap use it.
  url: (process.env.SITE_URL ?? 'https://astrix.in').replace(/\/$/, ''),
  city: { slug: 'mumbai', name: 'Mumbai' },
  description:
    'Tickets for films, gigs, matches, plays and stand-up in Mumbai. Pick your exact seat, see the whole price first, and it is held for you while you pay.',
  holdMinutes: 8,
  feePaise: 3000,
  placeholder: { domain: true },
};

export const theatreCopy = {
  label: 'Astrix, Mumbai',
  title: 'Your seat is waiting.',
  cue: 'Scroll to walk in',
  seated: 'Row E, seat 7. Lights down.',
  end: 'Pick yours.',
  cta: 'Find a show',
  screenTitle: 'Lights down.',
};

export const footer = {
  rights: '© 2026 Astrix',
};

export const notFound = {
  label: 'Row Z, seat 404',
  title: 'This seat is not on any map.',
  text: 'The page you asked for was moved, sold out of existence, or never existed.',
  back: 'Back to what is on',
};
