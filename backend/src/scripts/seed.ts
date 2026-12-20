/**
 * Dev seed: admin + staff users, two cities, a cinema and an arena, a few (fictional) events and
 * three days of shows. Safe to re-run: does nothing if already seeded.
 */
import { pool } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { redis } from '../redis.js';
import * as catalog from '../modules/catalog/service.js';
import type { LayoutRow } from '../modules/catalog/service.js';
import { ARENA_CATEGORIES, CINEMA_CATEGORIES, CINEMA_NOTE, WHEELCHAIR_FRONT } from './seat-plans.js';

const rows = (labels: string, count: number, seatType: string, extra: Partial<LayoutRow> = {}): LayoutRow[] =>
  [...labels].map((label) => ({ label, count, seatType, ...extra }));

/** A local IST wall-clock time n days from today, as a Date. */
function ist(daysAhead: number, hh: number, mm: number): Date {
  const now = new Date();
  const istNow = new Date(now.getTime() + 330 * 60_000);
  const d = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + daysAhead, hh, mm));
  return new Date(d.getTime() - 330 * 60_000);
}

async function main() {
  await migrate();
  const exists = await pool.query(`SELECT 1 FROM cities WHERE slug = 'mumbai'`);
  if (exists.rowCount) {
    console.log('already seeded');
    return;
  }

  await pool.query(
    `INSERT INTO users(phone, name, role) VALUES ('+910000000001', 'Admin', 'admin'), ('+910000000002', 'Gate Staff', 'staff')
     ON CONFLICT (phone) DO NOTHING`,
  );

  const mumbai = await catalog.createCity({ name: 'Mumbai', slug: 'mumbai' });
  await catalog.createCity({ name: 'Bengaluru', slug: 'bengaluru' });

  const cinema = await catalog.createVenue({ cityId: mumbai.id, name: 'Astrix Cinemas, Lower Parel', address: 'Senapati Bapat Marg' });
  const audi1 = await catalog.createScreen({
    venueId: cinema.id,
    name: 'Audi 1',
    categories: CINEMA_CATEGORIES,
    notes: CINEMA_NOTE,
    rows: [
      { label: 'A', count: 16, seatType: 'standard', aisleAfter: [4, 12], ...WHEELCHAIR_FRONT },
      ...rows('BCD', 16, 'standard', { aisleAfter: [4, 12] }),
      ...rows('EFGH', 16, 'premium', { aisleAfter: [4, 12] }),
      ...rows('JK', 10, 'recliner', { offset: 3, aisleAfter: [5] }),
    ],
  });
  const audi2 = await catalog.createScreen({
    venueId: cinema.id,
    name: 'Audi 2',
    categories: CINEMA_CATEGORIES,
    notes: CINEMA_NOTE,
    rows: [{ label: 'A', count: 12, seatType: 'standard', aisleAfter: [6], ...WHEELCHAIR_FRONT }, ...rows('BCDEFGH', 12, 'standard', { aisleAfter: [6] })],
  });

  const arena = await catalog.createVenue({ cityId: mumbai.id, name: 'Harbour Arena', address: 'Worli Sea Face' });
  const arenaFloor = await catalog.createScreen({
    venueId: arena.id,
    name: 'Main Stage',
    categories: ARENA_CATEGORIES,
    rows: [
      ...rows('ABC', 30, 'vip', { section: 'FLOOR', aisleAfter: [15] }),
      ...rows('DEFGHJ', 40, 'gold', { section: 'LOWER', aisleAfter: [10, 30] }),
      ...rows('KLMNPQ', 40, 'silver', { section: 'UPPER', aisleAfter: [10, 30] }),
    ],
  });

  const film1 = await catalog.createEvent({
    kind: 'movie', title: 'The Last Monsoon', durationMin: 142, language: 'Hindi', certificate: 'UA13+',
    genres: ['Drama', 'Thriller'], description: 'A fishing village bets everything on one final season.',
  });
  const film2 = await catalog.createEvent({
    kind: 'movie', title: 'Orbit Kids', durationMin: 98, language: 'English', certificate: 'U',
    genres: ['Animation', 'Family'], description: 'Three siblings stow away on a cargo shuttle to the Moon.',
  });
  const gig = await catalog.createEvent({
    kind: 'concert', title: 'Neon Tides: Live', durationMin: 150, language: 'English',
    genres: ['Electronic'], description: 'An all-night audiovisual set on the harbour.',
  });

  const moviePrices = { standard: 25000, premium: 35000, recliner: 65000 };
  let shows = 0;
  for (let day = 0; day < 3; day++) {
    for (const [h, m] of [[10, 0], [14, 0], [18, 30], [22, 15]] as const) {
      const startsAt = ist(day, h, m);
      if (startsAt <= new Date()) continue;
      await catalog.createShow({ eventId: film1.id, screenId: audi1.id, startsAt, prices: moviePrices });
      await catalog.createShow({ eventId: film2.id, screenId: audi2.id, startsAt: ist(day, h - 1, m), prices: { standard: 20000 } }).catch(() => {});
      shows += 2;
    }
  }
  await catalog.createShow({
    eventId: gig.id, screenId: arenaFloor.id, startsAt: ist(10, 19, 0),
    prices: { vip: 1500000, gold: 650000, silver: 250000 },
  });
  shows += 1;

  console.log(`seeded: 2 cities, 2 venues, 3 screens, 3 events, ~${shows} shows`);
  console.log('admin login: +910000000001   gate staff: +910000000002   (request an OTP; dev returns devCode)');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
    redis.disconnect();
  });
