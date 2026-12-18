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
  label: 'Movies, concerts, comedy, theatre and sports',
  title: "Book what's on in Mumbai.",
  lede: 'Showtimes, seats and tickets for every film, gig, play and match in the city, in one place.',
  primary: 'Browse movies',
  secondary: 'Live events',
  cue: 'Scroll to see how booking works',
  beats: [
    {
      step: 'Find',
      title: 'Every cinema and showtime, side by side.',
      text: 'Compare times, languages and prices across venues near you, for today and the week ahead.',
    },
    {
      step: 'Choose',
      title: 'Pick the exact seat you want.',
      text: `See the live seat map. Once you pick, the seat is held for you for ${site.holdMinutes} minutes while you pay.`,
    },
  ],
  end: 'Pay once. Your ticket is ready instantly.',
  cta: 'See all shows',
  screenTitle: 'Lights down.',
};

export const footer = {
  rights: '© 2026 Astrix',
  // TMDB's terms require this credit wherever their data or images appear.
  tmdb: 'Film data and images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.',
};

export const notFound = {
  label: 'Row Z, seat 404',
  title: 'This seat is not on any map.',
  text: 'The page you asked for was moved, sold out of existence, or never existed.',
  back: 'Back to what is on',
};
