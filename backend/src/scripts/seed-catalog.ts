/**
 * Dev catalogue: enough fictional films, gigs, stand-up, plays and sport to browse like a real
 * ticketing app, with a week of showtimes. Additive and safe to re-run: venues and screens are
 * matched by name, events by title, and a show that would overlap one already on a screen is skipped.
 *
 *   npm run db:seed:catalog
 */
import { pool } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { redis } from '../redis.js';
import * as catalog from '../modules/catalog/service.js';
import type { LayoutRow, SeatCategory } from '../modules/catalog/service.js';
import { ARENA_CATEGORIES, CINEMA_CATEGORIES, CINEMA_NOTE, COMEDY_CATEGORIES, PLAYHOUSE_CATEGORIES, STADIUM_CATEGORIES, WHEELCHAIR_FRONT } from './seat-plans.js';

type Kind = 'movie' | 'concert' | 'play' | 'sport' | 'comedy';
interface EventSpec {
  kind: Kind;
  title: string;
  durationMin: number;
  language: string;
  certificate?: string;
  genres: string[];
  description: string;
}

const rows = (labels: string, count: number, seatType: string, extra: Partial<LayoutRow> = {}): LayoutRow[] =>
  [...labels].map((label) => ({ label, count, seatType, ...extra }));

/** A local IST wall-clock time n days from today. */
function ist(daysAhead: number, hh: number, mm: number): Date {
  const istNow = new Date(Date.now() + 330 * 60_000);
  const d = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + daysAhead, hh, mm));
  return new Date(d.getTime() - 330 * 60_000);
}

async function cityId(slug: string): Promise<string> {
  const { rows: r } = await pool.query<{ id: string }>('SELECT id FROM cities WHERE slug = $1', [slug]);
  if (!r[0]) throw new Error(`city ${slug} missing: run npm run db:seed first`);
  return r[0].id;
}

async function venue(city: string, name: string, address: string): Promise<string> {
  const found = await pool.query<{ id: string }>('SELECT id FROM venues WHERE name = $1', [name]);
  if (found.rows[0]) return found.rows[0].id;
  return (await catalog.createVenue({ cityId: city, name, address })).id;
}

/**
 * A screen with its seat plan. An existing screen keeps its seats (shows and bookings point at them)
 * but gets the plan's category names, limits, note and accessible seats.
 */
async function screen(venueId: string, name: string, layout: LayoutRow[], categories: SeatCategory[], notes?: string): Promise<string> {
  const found = await pool.query<{ id: string }>('SELECT id FROM screens WHERE venue_id = $1 AND name = $2', [venueId, name]);
  if (!found.rows[0]) return (await catalog.createScreen({ venueId, name, rows: layout, categories, notes })).id;
  const id = found.rows[0].id;
  const used = new Set(layout.map((r) => r.seatType));
  await catalog.setSeatCategories(id, categories.filter((c) => used.has(c.code)));
  await pool.query('UPDATE screens SET notes = $2 WHERE id = $1', [id, notes ?? null]);
  for (const r of layout) {
    if (!r.accessible?.length && !r.companion?.length) continue;
    await pool.query(
      `UPDATE seats SET accessible = seat_number = ANY($4::int[]), companion = seat_number = ANY($5::int[])
        WHERE screen_id = $1 AND section = $2 AND row_label = $3`,
      [id, r.section ?? 'MAIN', r.label, r.accessible ?? [], r.companion ?? []],
    );
  }
  return id;
}

async function event(spec: EventSpec): Promise<{ id: string; durationMin: number }> {
  const found = await pool.query<{ id: string; duration_min: number }>('SELECT id, duration_min FROM events WHERE title = $1', [spec.title]);
  if (found.rows[0]) return { id: found.rows[0].id, durationMin: found.rows[0].duration_min };
  const e = await catalog.createEvent(spec);
  return { id: e.id, durationMin: spec.durationMin };
}

let created = 0;
async function show(eventId: string, screenId: string, startsAt: Date, prices: Record<string, number>) {
  if (startsAt <= new Date()) return;
  try {
    await catalog.createShow({ eventId, screenId, startsAt, prices });
    created++;
  } catch (err) {
    if ((err as { code?: string }).code !== 'SHOW_OVERLAP') throw err;
  }
}

/** Fill a screen for `days` days, rotating its films back to back from 09:30 to about 23:30. */
async function programme(screenId: string, films: { id: string; durationMin: number }[], prices: Record<string, number>, days = 7) {
  for (let day = 0; day < days; day++) {
    let minute = 9 * 60 + 30 + (day % 3) * 15;
    let i = day;
    while (minute < 23 * 60 + 15) {
      const film = films[i % films.length]!;
      await show(film.id, screenId, ist(day, Math.floor(minute / 60), minute % 60), prices);
      // next start: after the film, cleaning and ads, rounded up to the quarter hour
      minute = Math.ceil((minute + film.durationMin + 25) / 15) * 15;
      i++;
    }
  }
}

const MOVIES: EventSpec[] = [
  { kind: 'movie', title: 'Dabba Days', durationMin: 128, language: 'Hindi', certificate: 'UA7+', genres: ['Comedy', 'Drama'], description: 'A lunchbox carrier swaps one tiffin on purpose and starts a feud between two office floors.' },
  { kind: 'movie', title: 'Northbound Local', durationMin: 136, language: 'Marathi', certificate: 'UA16+', genres: ['Thriller'], description: 'Twelve stations, one stolen ledger and a ticket checker who notices everything.' },
  { kind: 'movie', title: 'Saffron Skies', durationMin: 151, language: 'Hindi', certificate: 'U', genres: ['Romance', 'Musical'], description: 'A kite maker and a radio host fall for each other one song request at a time.' },
  { kind: 'movie', title: 'The Ninth Floor', durationMin: 104, language: 'English', certificate: 'A', genres: ['Horror'], description: 'The lift in a new tower keeps stopping at a floor the plans say does not exist.' },
  { kind: 'movie', title: 'Iron Monsoon', durationMin: 162, language: 'Tamil', certificate: 'UA13+', genres: ['Action'], description: 'A dockworker takes on a smuggling syndicate during the worst storm in fifty years.' },
  { kind: 'movie', title: 'Little Lighthouse', durationMin: 92, language: 'English', certificate: 'U', genres: ['Animation', 'Family'], description: 'The smallest lighthouse on the coast decides to guide one last ship home.' },
  { kind: 'movie', title: 'Second Innings', durationMin: 140, language: 'Hindi', certificate: 'UA7+', genres: ['Sports', 'Drama'], description: 'A retired fast bowler coaches a girls team from his old school to their first final.' },
];

const LIVE: (EventSpec & { venue: string; dates: [number, number, number][]; prices: Record<string, number> })[] = [
  { kind: 'concert', title: 'Raga Underground', durationMin: 150, language: 'Instrumental', genres: ['Indie', 'Fusion'], description: 'Sitar, modular synths and a drummer who refuses to keep still.', venue: 'Harbour Arena', dates: [[3, 20, 0], [4, 20, 0]], prices: { vip: 450000, gold: 220000, silver: 99900 } },
  { kind: 'concert', title: 'Bombay Brass Night', durationMin: 120, language: 'Instrumental', genres: ['Jazz'], description: 'A twelve-piece brass band plays the city back to itself.', venue: 'Harbour Arena', dates: [[6, 19, 30]], prices: { vip: 300000, gold: 150000, silver: 79900 } },
  { kind: 'comedy', title: 'Tiffin Talk', durationMin: 90, language: 'Hindi, English', genres: ['Stand-up'], description: 'An hour of stand-up about family WhatsApp groups and the people who run them.', venue: 'The Loft, Bandra', dates: [[0, 21, 0], [1, 21, 0], [2, 21, 0], [5, 20, 0]], prices: { standard: 59900, front: 89900 } },
  { kind: 'comedy', title: 'Overthinkers Anonymous', durationMin: 75, language: 'English', genres: ['Stand-up'], description: 'Three comics, one microphone, no conclusions.', venue: 'The Loft, Bandra', dates: [[3, 22, 45], [4, 22, 45]], prices: { standard: 49900, front: 69900 } },
  { kind: 'play', title: 'The Chawl Wedding', durationMin: 110, language: 'Hindi', genres: ['Comedy', 'Theatre'], description: 'Forty neighbours, one courtyard and a wedding nobody agreed to host.', venue: 'Juhu Playhouse', dates: [[1, 19, 30], [2, 19, 30], [6, 16, 0]], prices: { stalls: 79900, balcony: 49900 } },
  { kind: 'play', title: 'Salt and Sea', durationMin: 95, language: 'English', genres: ['Drama', 'Theatre'], description: 'Two sisters argue over their late father\u2019s fishing boat for one long night.', venue: 'Juhu Playhouse', dates: [[4, 19, 30], [5, 19, 30]], prices: { stalls: 69900, balcony: 39900 } },
  { kind: 'sport', title: 'Mumbai Tide FC vs Goa Surf FC', durationMin: 120, language: 'Football', genres: ['Football', 'League'], description: 'The coastal derby, under lights, with both sides level on points.', venue: 'Bayview Stadium', dates: [[5, 19, 0]], prices: { pavilion: 250000, east: 89900, west: 89900 } },
  { kind: 'sport', title: 'Mariners vs Peshwas', durationMin: 90, language: 'Kabaddi', genres: ['Kabaddi', 'League'], description: 'Mumbai Mariners host Pune Peshwas in the last league night of the season.', venue: 'Bayview Stadium', dates: [[2, 20, 0]], prices: { pavilion: 150000, east: 49900, west: 49900 } },
];

async function main() {
  await migrate(() => {});
  const mumbai = await cityId('mumbai');
  const bengaluru = await cityId('bengaluru');

  // ── cinemas ──
  const lowerParel = await venue(mumbai, 'Astrix Cinemas, Lower Parel', 'Senapati Bapat Marg');
  const andheri = await venue(mumbai, 'Astrix Cinemas, Andheri', 'Link Road, Andheri West');
  const indiranagar = await venue(bengaluru, 'Astrix Cinemas, Indiranagar', '100 Feet Road');
  const bigRoom = [
    { label: 'A', count: 16, seatType: 'standard', aisleAfter: [4, 12], ...WHEELCHAIR_FRONT },
    ...rows('BCD', 16, 'standard', { aisleAfter: [4, 12] }),
    ...rows('EFGH', 16, 'premium', { aisleAfter: [4, 12] }),
    ...rows('JK', 10, 'recliner', { offset: 3, aisleAfter: [5] }),
  ];
  const midRoom = [
    { label: 'A', count: 14, seatType: 'standard', aisleAfter: [7], ...WHEELCHAIR_FRONT },
    ...rows('BCDEF', 14, 'standard', { aisleAfter: [7] }),
    ...rows('GH', 14, 'premium', { aisleAfter: [7] }),
  ];
  // Lower Parel's Audi 1 and 2 come from db:seed; this gives them the same plan details
  await screen(lowerParel, 'Audi 1', bigRoom, CINEMA_CATEGORIES, CINEMA_NOTE);
  await screen(lowerParel, 'Audi 2', [{ label: 'A', count: 12, seatType: 'standard', ...WHEELCHAIR_FRONT }], CINEMA_CATEGORIES, CINEMA_NOTE);
  const lp3 = await screen(lowerParel, 'Audi 3', midRoom, CINEMA_CATEGORIES, CINEMA_NOTE);
  const an1 = await screen(andheri, 'Audi 1', bigRoom, CINEMA_CATEGORIES, CINEMA_NOTE);
  const an2 = await screen(andheri, 'Audi 2', midRoom, CINEMA_CATEGORIES, CINEMA_NOTE);
  const in1 = await screen(indiranagar, 'Audi 1', bigRoom, CINEMA_CATEGORIES, CINEMA_NOTE);

  const films = await Promise.all(MOVIES.map(event));
  const [dabba, northbound, saffron, ninth, iron, lighthouse, innings] = films as [
    Awaited<ReturnType<typeof event>>, Awaited<ReturnType<typeof event>>, Awaited<ReturnType<typeof event>>,
    Awaited<ReturnType<typeof event>>, Awaited<ReturnType<typeof event>>, Awaited<ReturnType<typeof event>>,
    Awaited<ReturnType<typeof event>>,
  ];
  const big = { standard: 26000, premium: 36000, recliner: 69000 };
  const mid = { standard: 22000, premium: 30000 };
  await programme(lp3, [dabba, ninth, lighthouse], mid);
  await programme(an1, [iron, saffron, innings], big);
  await programme(an2, [northbound, dabba, lighthouse, ninth], mid);
  await programme(in1, [iron, saffron, ninth, innings], big);

  // ── live venues ──
  const arena = await venue(mumbai, 'Harbour Arena', 'Worli Sea Face');
  const arenaScreen = (await pool.query<{ id: string }>('SELECT id FROM screens WHERE venue_id = $1 LIMIT 1', [arena])).rows[0]!.id;
  await catalog.setSeatCategories(arenaScreen, ARENA_CATEGORIES); // created by db:seed
  const loft = await venue(mumbai, 'The Loft, Bandra', 'Hill Road, Bandra West');
  const loftRoom = await screen(loft, 'Main Room', [...rows('AB', 12, 'front'), ...rows('CDEFG', 14, 'standard')], COMEDY_CATEGORIES);
  const playhouse = await venue(mumbai, 'Juhu Playhouse', 'Juhu Church Road');
  const playRoom = await screen(playhouse, 'Main Stage', [...rows('ABCDEFGH', 20, 'stalls', { aisleAfter: [10] }), ...rows('JKLM', 22, 'balcony', { section: 'BALCONY', aisleAfter: [11] })], PLAYHOUSE_CATEGORIES);
  const stadium = await venue(mumbai, 'Bayview Stadium', 'Marine Lines');
  const stand = await screen(stadium, 'Main Bowl', [
    ...rows('ABCD', 30, 'pavilion', { section: 'PAVILION', aisleAfter: [15] }),
    ...rows('EFGHJK', 40, 'east', { section: 'EAST', aisleAfter: [10, 30] }),
    ...rows('LMNPQR', 40, 'west', { section: 'WEST', aisleAfter: [10, 30] }),
  ], STADIUM_CATEGORIES);
  const room: Record<string, string> = { 'Harbour Arena': arenaScreen, 'The Loft, Bandra': loftRoom, 'Juhu Playhouse': playRoom, 'Bayview Stadium': stand };

  for (const live of LIVE) {
    const e = await event(live);
    for (const [d, h, m] of live.dates) await show(e.id, room[live.venue]!, ist(d, h, m), live.prices);
  }

  const counts = await pool.query<{ kind: string; n: number }>(
    `SELECT e.kind, count(DISTINCT e.id)::int AS n FROM events e JOIN shows s ON s.event_id = e.id WHERE s.starts_at > now() GROUP BY e.kind ORDER BY e.kind`,
  );
  console.log(`catalogue: ${created} new shows; events on sale by kind: ${counts.rows.map((r) => `${r.kind} ${r.n}`).join(', ')}`);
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
