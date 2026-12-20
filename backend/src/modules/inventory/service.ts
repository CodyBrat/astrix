import { pool } from '../../db/pool.js';
import { redis } from '../../redis.js';
import { config } from '../../config.js';
import { notFound } from '../../lib/errors.js';
import { seatMapCacheKey, type SeatStatus } from './live.js';

const CACHE_TTL_MS = 2_000;

export type Availability = 'available' | 'filling_fast' | 'sold_out';

export interface SeatMap {
  show: {
    id: string;
    startsAt: string;
    status: string;
    event: { id: string; title: string; kind: string };
    venue: { id: string; name: string };
    /** `position`: which edge of the grid the screen (or stage) is drawn at. `notes`: shown with the map. */
    screen: { id: string; name: string; position: 'top' | 'bottom'; notes: string | null };
  };
  pricing: { currency: 'INR'; convenienceFeePaisePerSeat: number };
  holdTtlSeconds: number;
  maxSeatsPerBooking: number;
  /** Size of the seat grid in cells. Seats sit at (x, y); cells with no seat are aisles or gaps. */
  grid: { columns: number; rows: number };
  /** Row labels to draw beside the grid, in grid order. */
  rows: Array<{ label: string; section: string; y: number }>;
  /** Sections in grid order, with the grid rows each covers (for headings such as "BALCONY"). */
  sections: Array<{ name: string; fromY: number; toY: number }>;
  /** The screen's seat categories, best first, with this show's prices and live availability. */
  categories: Array<{
    code: string;
    name: string;
    /** At most this many seats of the category in one booking; null means only maxSeatsPerBooking applies. */
    maxPerBooking: number | null;
    minPricePaise: number;
    maxPricePaise: number;
    seatsTotal: number;
    seatsAvailable: number;
    availability: Availability;
  }>;
  seats: Array<{
    id: number;
    section: string;
    row: string;
    number: number;
    /** The seat's category code (see `categories`). */
    type: string;
    x: number;
    y: number;
    pricePaise: number;
    status: SeatStatus;
    /** A wheelchair space. */
    accessible: boolean;
    /** A seat for a wheelchair user's companion. */
    companion: boolean;
    /** Seats sharing a key (couple, sofa) can only be booked together. */
    groupKey: string | null;
  }>;
}

/** The same thresholds the showtimes list uses: none left, or under a fifth left. */
export const availabilityOf = (available: number, total: number): Availability =>
  available === 0 ? 'sold_out' : available / total < 0.2 ? 'filling_fast' : 'available';

/**
 * Read-mostly view of a show's seats. Served from a 2s Redis cache that every seat change
 * invalidates, so a flash crowd refreshing the page costs one DB query per show per 2 s at most.
 * Fees are part of the response so the price shown is the price paid.
 */
export async function getSeatMap(showId: string): Promise<SeatMap> {
  const cached = await redis.get(seatMapCacheKey(showId)).catch(() => null);
  if (cached) return JSON.parse(cached) as SeatMap;

  const head = await pool.query(
    `SELECT sh.id, sh.starts_at, sh.status,
            e.id AS event_id, e.title, e.kind, v.id AS venue_id, v.name AS venue_name,
            sc.id AS screen_id, sc.name AS screen_name, sc.screen_position, sc.notes AS screen_notes
     FROM shows sh JOIN events e ON e.id = sh.event_id
     JOIN screens sc ON sc.id = sh.screen_id JOIN venues v ON v.id = sc.venue_id
     WHERE sh.id = $1`,
    [showId],
  );
  const h = head.rows[0];
  if (!h) throw notFound('Show');

  // An expired hold is reported as available: it IS available, the hold path will take it.
  const seats = await pool.query(
    `SELECT ss.id, s.section, s.row_label, s.seat_number, s.seat_type, s.x, s.y, ss.price_paise,
            s.accessible, s.companion, s.group_key,
            CASE WHEN ss.status = 'held' AND ss.hold_expires_at < now() THEN 'available' ELSE ss.status END AS status
     FROM show_seats ss JOIN seats s ON s.id = ss.seat_id
     WHERE ss.show_id = $1
     ORDER BY s.y, s.x`,
    [showId],
  );

  const categoryRows = await pool.query<{ code: string; name: string; max_per_booking: number | null }>(
    'SELECT code, name, max_per_booking FROM seat_categories WHERE screen_id = $1 ORDER BY sort_order, code',
    [h.screen_id],
  );

  const seatList: SeatMap['seats'] = seats.rows.map((r) => ({
    id: r.id,
    section: r.section,
    row: r.row_label,
    number: r.seat_number,
    type: r.seat_type,
    x: r.x,
    y: r.y,
    pricePaise: Number(r.price_paise),
    status: r.status,
    accessible: r.accessible,
    companion: r.companion,
    groupKey: r.group_key,
  }));

  // rows and sections in grid order (seats are already sorted by y, then x)
  const rowList: SeatMap['rows'] = [];
  const sectionList: SeatMap['sections'] = [];
  for (const seat of seatList) {
    const lastRow = rowList[rowList.length - 1];
    if (!lastRow || lastRow.y !== seat.y || lastRow.label !== seat.row) rowList.push({ label: seat.row, section: seat.section, y: seat.y });
    const lastSection = sectionList[sectionList.length - 1];
    if (lastSection?.name === seat.section) lastSection.toY = seat.y;
    else sectionList.push({ name: seat.section, fromY: seat.y, toY: seat.y });
  }

  const categories: SeatMap['categories'] = categoryRows.rows.flatMap((c) => {
    const own = seatList.filter((seat) => seat.type === c.code);
    if (!own.length) return [];
    const prices = own.map((seat) => seat.pricePaise);
    const available = own.filter((seat) => seat.status === 'available').length;
    return [{
      code: c.code,
      name: c.name,
      maxPerBooking: c.max_per_booking,
      minPricePaise: Math.min(...prices),
      maxPricePaise: Math.max(...prices),
      seatsTotal: own.length,
      seatsAvailable: available,
      availability: availabilityOf(available, own.length),
    }];
  });

  const map: SeatMap = {
    show: {
      id: h.id,
      startsAt: h.starts_at.toISOString(),
      status: h.status,
      event: { id: h.event_id, title: h.title, kind: h.kind },
      venue: { id: h.venue_id, name: h.venue_name },
      screen: { id: h.screen_id, name: h.screen_name, position: h.screen_position, notes: h.screen_notes },
    },
    pricing: { currency: 'INR', convenienceFeePaisePerSeat: config.CONVENIENCE_FEE_PAISE_PER_SEAT },
    holdTtlSeconds: config.HOLD_TTL_SECONDS,
    maxSeatsPerBooking: config.MAX_SEATS_PER_BOOKING,
    grid: {
      columns: seatList.length ? Math.max(...seatList.map((seat) => seat.x)) + 1 : 0,
      rows: seatList.length ? Math.max(...seatList.map((seat) => seat.y)) + 1 : 0,
    },
    rows: rowList,
    sections: sectionList,
    categories,
    seats: seatList,
  };
  await redis.set(seatMapCacheKey(showId), JSON.stringify(map), 'PX', CACHE_TTL_MS).catch(() => {});
  return map;
}
