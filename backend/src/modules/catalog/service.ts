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
  /** The seat category code (see SeatCategory). Prices are set per category for each show. */
  seatType: string;
  section?: string;
  /** Seat numbers after which an aisle gap is drawn. */
  aisleAfter?: number[];
  /** Blank grid cells before seat 1 (for curved / offset rows). */
  offset?: number;
  /** Seat numbers that are wheelchair spaces. */
  accessible?: number[];
  /** Seat numbers kept for a wheelchair user's companion. */
  companion?: number[];
  /** Couple or sofa seats sold only together, as lists of seat numbers, e.g. [[1, 2], [3, 4]]. */
  groups?: number[][];
}

export interface SeatCategory {
  code: string;
  name: string;
  /** At most this many seats of the category in one booking. */
  maxPerBooking?: number;
}

export interface ScreenInput {
  venueId: string;
  name: string;
  rows: LayoutRow[];
  /** Best first. Entries no row uses are ignored; seat types with no entry get a category named after the code. */
  categories?: SeatCategory[];
  screenPosition?: 'top' | 'bottom';
  notes?: string;
}

const titleCase = (code: string) => code.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Checks a layout before anything is written: seat numbers in range, groups disjoint, categories known. */
function validateLayout(input: ScreenInput) {
  const labels = new Set<string>();
  for (const r of input.rows) {
    const key = `${r.section ?? 'MAIN'}/${r.label}`;
    if (labels.has(key)) throw badRequest(`Row ${r.label} appears twice in section ${r.section ?? 'MAIN'}`);
    labels.add(key);
    const inRange = (n: number) => Number.isInteger(n) && n >= 1 && n <= r.count;
    for (const [what, list] of [['accessible', r.accessible], ['companion', r.companion], ['aisleAfter', r.aisleAfter]] as const) {
      const bad = (list ?? []).filter((n) => !inRange(n));
      if (bad.length) throw badRequest(`Row ${r.label}: ${what} seat ${bad.join(', ')} is not between 1 and ${r.count}`);
    }
    const grouped = new Set<number>();
    for (const g of r.groups ?? []) {
      if (g.length < 2) throw badRequest(`Row ${r.label}: a seat group needs at least 2 seats`);
      for (const n of g) {
        if (!inRange(n)) throw badRequest(`Row ${r.label}: group seat ${n} is not between 1 and ${r.count}`);
        if (grouped.has(n)) throw badRequest(`Row ${r.label}: seat ${n} is in two groups`);
        grouped.add(n);
      }
    }
  }
  const codes = new Set<string>();
  for (const c of input.categories ?? []) {
    if (codes.has(c.code)) throw badRequest(`Category ${c.code} is defined twice`);
    codes.add(c.code);
  }
}

/** Creates a screen, its seat categories and its physical seats from a compact row description. */
export async function createScreen(input: ScreenInput) {
  validateLayout(input);
  return tx(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO screens(venue_id, name, screen_position, notes) VALUES ($1, $2, $3, $4) RETURNING *`,
      [input.venueId, input.name, input.screenPosition ?? 'top', input.notes ?? null],
    );
    const screen = rows[0];

    // categories: the ones given, in order, then any seat type the rows use but the list leaves out
    const used = [...new Set(input.rows.map((r) => r.seatType))];
    const given = (input.categories ?? []).filter((c) => used.includes(c.code));
    const categories = [...given, ...used.filter((t) => !given.some((c) => c.code === t)).map((code) => ({ code, name: titleCase(code) }))];
    await db.query(
      `INSERT INTO seat_categories(screen_id, code, name, sort_order, max_per_booking)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::int[], $5::int[])`,
      [screen.id, categories.map((c) => c.code), categories.map((c) => c.name), categories.map((_, i) => i),
       categories.map((c) => ('maxPerBooking' in c ? c.maxPerBooking ?? null : null))],
    );

    const cols = {
      section: [] as string[], row: [] as string[], num: [] as number[], type: [] as string[],
      x: [] as number[], y: [] as number[], accessible: [] as boolean[], companion: [] as boolean[], group: [] as (string | null)[],
    };
    input.rows.forEach((r, y) => {
      const aisles = new Set(r.aisleAfter ?? []);
      const accessible = new Set(r.accessible ?? []);
      const companion = new Set(r.companion ?? []);
      const groupOf = new Map<number, string>();
      for (const g of r.groups ?? []) for (const n of g) groupOf.set(n, `${r.section ?? 'MAIN'}/${r.label}/${Math.min(...g)}`);
      let x = r.offset ?? 0;
      for (let n = 1; n <= r.count; n++) {
        cols.section.push(r.section ?? 'MAIN');
        cols.row.push(r.label);
        cols.num.push(n);
        cols.type.push(r.seatType);
        cols.x.push(x);
        cols.y.push(y);
        cols.accessible.push(accessible.has(n));
        cols.companion.push(companion.has(n));
        cols.group.push(groupOf.get(n) ?? null);
        x += aisles.has(n) ? 2 : 1;
      }
    });
    await db.query(
      `INSERT INTO seats(screen_id, section, row_label, seat_number, seat_type, x, y, accessible, companion, group_key)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::int[], $5::text[], $6::int[], $7::int[], $8::bool[], $9::bool[], $10::text[])`,
      [screen.id, cols.section, cols.row, cols.num, cols.type, cols.x, cols.y, cols.accessible, cols.companion, cols.group],
    );
    return { ...screen, seatCount: cols.num.length, categories };
  });
}

/**
 * Renames, reorders and sets limits on a screen's existing categories (best first). Every code must
 * already be used by the screen's seats; codes left out keep their name and go after the listed ones.
 */
export async function setSeatCategories(screenId: string, categories: SeatCategory[]) {
  return tx(async (db) => {
    const { rows } = await db.query<{ code: string }>('SELECT code FROM seat_categories WHERE screen_id = $1 ORDER BY sort_order FOR UPDATE', [screenId]);
    if (!rows.length) throw notFound('Screen');
    const known = rows.map((r) => r.code);
    const unknown = categories.filter((c) => !known.includes(c.code)).map((c) => c.code);
    if (unknown.length) throw badRequest(`This screen has no seats of category ${unknown.join(', ')}`);
    const order = [...categories.map((c) => c.code), ...known.filter((k) => !categories.some((c) => c.code === k))];
    for (const [i, code] of order.entries()) {
      const c = categories.find((x) => x.code === code);
      await db.query(
        `UPDATE seat_categories SET sort_order = $3,
            name = COALESCE($4, name), max_per_booking = CASE WHEN $5::boolean THEN $6::int ELSE max_per_booking END
          WHERE screen_id = $1 AND code = $2`,
        [screenId, code, i, c?.name ?? null, c !== undefined, c?.maxPerBooking ?? null],
      );
    }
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
