import { pool, tx } from '../../db/pool.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { emit } from '../../lib/outbox.js';

// ───────────── Admin writes ─────────────

export async function createCity(input: { name: string; slug: string; timezone?: string }) {
  const { rows } = await pool.query(
    `INSERT INTO cities(name, slug, timezone) VALUES ($1, $2, COALESCE($3, 'Asia/Kolkata')) RETURNING *`,
    [input.name, input.slug, input.timezone ?? null],
  );
  return rows[0];
}

export async function createVenue(input: { cityId: string; name: string; address?: string; lat?: number; lng?: number }) {
  const { rows } = await pool.query(
    `INSERT INTO venues(city_id, name, address, lat, lng) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [input.cityId, input.name, input.address ?? null, input.lat ?? null, input.lng ?? null],
  );
  return rows[0];
}

export interface LayoutRow {
  label: string;
  count: number;
  seatType: string;
  section?: string;
  /** Seat numbers after which an aisle gap is drawn. */
  aisleAfter?: number[];
  /** Blank grid cells before seat 1 (for curved / offset rows). */
  offset?: number;
}

/** Creates a screen and its physical seats from a compact row description. */
export async function createScreen(input: { venueId: string; name: string; rows: LayoutRow[] }) {
  return tx(async (db) => {
    const { rows } = await db.query(`INSERT INTO screens(venue_id, name) VALUES ($1, $2) RETURNING *`, [
      input.venueId,
      input.name,
    ]);
    const screen = rows[0];

    const cols: { section: string[]; row: string[]; num: number[]; type: string[]; x: number[]; y: number[] } = {
      section: [], row: [], num: [], type: [], x: [], y: [],
    };
    input.rows.forEach((r, y) => {
      const aisles = new Set(r.aisleAfter ?? []);
      let x = r.offset ?? 0;
      for (let n = 1; n <= r.count; n++) {
        cols.section.push(r.section ?? 'MAIN');
        cols.row.push(r.label);
        cols.num.push(n);
        cols.type.push(r.seatType);
        cols.x.push(x);
        cols.y.push(y);
        x += aisles.has(n) ? 2 : 1;
      }
    });
    await db.query(
      `INSERT INTO seats(screen_id, section, row_label, seat_number, seat_type, x, y)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::int[], $5::text[], $6::int[], $7::int[])`,
      [screen.id, cols.section, cols.row, cols.num, cols.type, cols.x, cols.y],
    );
    return { ...screen, seatCount: cols.num.length };
  });
}

export async function createEvent(input: {
  kind: string;
  title: string;
  description?: string;
  durationMin: number;
  language?: string;
  certificate?: string;
  genres?: string[];
  posterUrl?: string;
}) {
  const { rows } = await pool.query(
    `INSERT INTO events(kind, title, description, duration_min, language, certificate, genres, poster_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [
      input.kind, input.title, input.description ?? null, input.durationMin, input.language ?? null,
      input.certificate ?? null, input.genres ?? [], input.posterUrl ?? null,
    ],
  );
  return rows[0];
}

const CLEANUP_BUFFER_MIN = 15;

/**
 * Schedules a show and materialises one show_seats row per physical seat, priced by seat type.
 * The screen row is locked so two admins can't schedule overlapping shows on it concurrently.
 */
export async function createShow(input: { eventId: string; screenId: string; startsAt: Date; prices: Record<string, number> }) {
  return tx(async (db) => {
    const ev = await db.query<{ duration_min: number }>('SELECT duration_min FROM events WHERE id = $1', [input.eventId]);
    if (!ev.rows[0]) throw notFound('Event');
    const scr = await db.query('SELECT id FROM screens WHERE id = $1 FOR UPDATE', [input.screenId]);
    if (!scr.rows[0]) throw notFound('Screen');

    const endsAt = new Date(input.startsAt.getTime() + (ev.rows[0].duration_min + CLEANUP_BUFFER_MIN) * 60_000);
    const overlap = await db.query(
      `SELECT id FROM shows WHERE screen_id = $1 AND status <> 'cancelled'
       AND starts_at < $3 AND ends_at > $2 LIMIT 1`,
      [input.screenId, input.startsAt, endsAt],
    );
    if (overlap.rows[0]) throw conflict('SHOW_OVERLAP', 'Screen already has a show in that slot', { showId: overlap.rows[0].id });

    const types = await db.query<{ seat_type: string }>('SELECT DISTINCT seat_type FROM seats WHERE screen_id = $1', [input.screenId]);
    const missing = types.rows.map((r) => r.seat_type).filter((t) => input.prices[t] === undefined);
    if (missing.length) throw badRequest(`Missing prices for seat types: ${missing.join(', ')}`);

    const { rows } = await db.query(
      `INSERT INTO shows(event_id, screen_id, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING *`,
      [input.eventId, input.screenId, input.startsAt, endsAt],
    );
    const show = rows[0];
    const inserted = await db.query(
      `INSERT INTO show_seats(show_id, seat_id, price_paise)
       SELECT $1, s.id, ($3::jsonb ->> s.seat_type)::bigint FROM seats s WHERE s.screen_id = $2`,
      [show.id, input.screenId, JSON.stringify(input.prices)],
    );
    await emit(db, 'show.created', show.id, { showId: show.id, eventId: input.eventId });
    return { ...show, seatCount: inserted.rowCount };
  });
}

// ───────────── Public reads ─────────────

export async function listCities() {
  const { rows } = await pool.query('SELECT id, name, slug, timezone FROM cities ORDER BY name');
  return rows;
}

/** Events with at least one upcoming on-sale show in the city. */
export async function listEventsInCity(citySlug: string, kind?: string) {
  const { rows } = await pool.query(
    `SELECT e.id, e.kind, e.title, e.language, e.certificate, e.genres, e.poster_url, e.duration_min,
            e.backdrop_url, e.rating, e.vote_count, e.release_date, e.source,
            min(sh.starts_at) AS next_show_at,
            count(DISTINCT sh.id)::int AS show_count,
            count(DISTINCT v.id)::int AS venue_count,
            (array_agg(v.name ORDER BY sh.starts_at))[1] AS next_venue,
            (SELECT min(ss.price_paise) FROM show_seats ss JOIN shows s2 ON s2.id = ss.show_id
              JOIN screens sc2 ON sc2.id = s2.screen_id JOIN venues v2 ON v2.id = sc2.venue_id
              WHERE s2.event_id = e.id AND v2.city_id = c.id AND s2.status = 'on_sale' AND s2.starts_at > now()
            ) AS min_price_paise
     FROM events e
     JOIN shows sh ON sh.event_id = e.id AND sh.status = 'on_sale' AND sh.starts_at > now()
     JOIN screens sc ON sc.id = sh.screen_id
     JOIN venues v ON v.id = sc.venue_id
     JOIN cities c ON c.id = v.city_id AND c.slug = $1
     WHERE ($2::text IS NULL OR e.kind = $2)
     GROUP BY e.id, c.id
     ORDER BY next_show_at`,
    [citySlug, kind ?? null],
  );
  return rows;
}

export async function getEvent(id: string) {
  const { rows } = await pool.query('SELECT * FROM events WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Event');
  return rows[0];
}

/** Shows for an event in a city on a local calendar date, grouped by venue, with price range and seats left. */
export async function listShows(eventId: string, citySlug: string, date: string) {
  const { rows } = await pool.query(
    `SELECT v.id AS venue_id, v.name AS venue_name, v.address,
            sh.id AS show_id, sh.starts_at, sc.name AS screen_name,
            min(ss.price_paise) AS min_price_paise, max(ss.price_paise) AS max_price_paise,
            count(*) FILTER (WHERE ss.status = 'available'
                             OR (ss.status = 'held' AND ss.hold_expires_at < now())) AS seats_available,
            count(*) AS seats_total
     FROM shows sh
     JOIN screens sc ON sc.id = sh.screen_id
     JOIN venues v ON v.id = sc.venue_id
     JOIN cities c ON c.id = v.city_id AND c.slug = $2
     JOIN show_seats ss ON ss.show_id = sh.id
     WHERE sh.event_id = $1 AND sh.status = 'on_sale' AND sh.starts_at > now()
       AND sh.starts_at >= ($3::date::timestamp AT TIME ZONE c.timezone)
       AND sh.starts_at <  (($3::date + 1)::timestamp AT TIME ZONE c.timezone)
     GROUP BY v.id, sh.id, sc.name
     ORDER BY v.name, sh.starts_at`,
    [eventId, citySlug, date],
  );

  const venues = new Map<string, { venueId: string; name: string; address: string | null; shows: unknown[] }>();
  for (const r of rows) {
    let v = venues.get(r.venue_id);
    if (!v) venues.set(r.venue_id, (v = { venueId: r.venue_id, name: r.venue_name, address: r.address, shows: [] }));
    const available = Number(r.seats_available);
    const total = Number(r.seats_total);
    v.shows.push({
      showId: r.show_id,
      startsAt: r.starts_at,
      screen: r.screen_name,
      minPricePaise: r.min_price_paise,
      maxPricePaise: r.max_price_paise,
      seatsAvailable: available,
      // Coarse signal for the UI ("filling fast") without leaking exact counts if we later choose to hide them.
      availability: available === 0 ? 'sold_out' : available / total < 0.2 ? 'filling_fast' : 'available',
    });
  }
  return [...venues.values()];
}
