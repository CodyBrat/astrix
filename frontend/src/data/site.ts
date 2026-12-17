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

export const nav = { home: 'Astrix home', now: 'Now showing', hold: 'Your seat', cities: 'Cities', book: 'Book' };

export const nowShowing = {
  label: 'Now showing',
  title: 'In Mumbai this week',
  empty: 'Nothing is on sale right now. New shows are added every morning.',
  book: 'See showtimes',
};

export const hold = {
  label: 'Your seat',
  title: 'A seat you pick stays yours while you decide.',
  steps: [
    {
      key: 'pick',
      name: 'Pick',
      text: 'Tap any seat on the map. Its price and the ₹30 booking fee sit side by side before you commit to anything.',
    },
    {
      key: 'held',
      name: 'Held',
      text: 'It is yours for eight minutes. Nobody else can take it while the clock runs, and the clock stays on your screen.',
    },
    {
      key: 'paid',
      name: 'Paid',
      text: 'Paid a minute late? If no one took the seat, it is still yours. If someone did, your refund starts that same minute.',
    },
    {
      key: 'in',
      name: 'Admitted',
      text: 'Your ticket is signed by us and opens the gate once. A screenshot forwarded to a group chat will not let a second person in.',
    },
  ],
  clockLabel: 'Held for you',
};

export const statement = {
  text: 'The price on the seat map is the price you pay.',
  small: 'The ₹30 booking fee per seat is printed next to every seat price. Nothing new appears at checkout.',
};

export const cities = {
  label: 'Cities',
  title: 'Where Astrix is open',
  live: (n: number) => `${n} ${n === 1 ? 'event' : 'events'} on sale`,
  none: 'Nothing on sale yet',
};

export const footer = {
  colophon: 'Set in Lexend. Seat holds, prices and seats left on this page come live from the Astrix booking system.',
  rights: '© 2026 Astrix',
};

export const notFound = {
  label: 'Row Z, seat 404',
  title: 'This seat is not on any map.',
  text: 'The page you asked for was moved, sold out of existence, or never existed.',
  back: 'Back to what is on',
};
