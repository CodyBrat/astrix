import { pool } from '../../db/pool.js';
import { redis } from '../../redis.js';
import { config } from '../../config.js';
import { notFound } from '../../lib/errors.js';
import { seatMapCacheKey, type SeatStatus } from './live.js';

const CACHE_TTL_MS = 2_000;

export interface SeatMap {
  show: {
    id: string;
    startsAt: string;
    status: string;
    event: { id: string; title: string; kind: string };
    venue: { id: string; name: string };
    screen: { id: string; name: string };
  };
  pricing: { currency: 'INR'; convenienceFeePaisePerSeat: number };
  holdTtlSeconds: number;
  maxSeatsPerBooking: number;
  seats: Array<{
    id: number;
    section: string;
    row: string;
    number: number;
    type: string;
    x: number;
    y: number;
    pricePaise: number;
    status: SeatStatus;
  }>;
}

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
            sc.id AS screen_id, sc.name AS screen_name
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
            CASE WHEN ss.status = 'held' AND ss.hold_expires_at < now() THEN 'available' ELSE ss.status END AS status
     FROM show_seats ss JOIN seats s ON s.id = ss.seat_id
     WHERE ss.show_id = $1
     ORDER BY s.y, s.x`,
    [showId],
  );

  const map: SeatMap = {
    show: {
      id: h.id,
      startsAt: h.starts_at.toISOString(),
      status: h.status,
      event: { id: h.event_id, title: h.title, kind: h.kind },
      venue: { id: h.venue_id, name: h.venue_name },
      screen: { id: h.screen_id, name: h.screen_name },
    },
    pricing: { currency: 'INR', convenienceFeePaisePerSeat: config.CONVENIENCE_FEE_PAISE_PER_SEAT },
    holdTtlSeconds: config.HOLD_TTL_SECONDS,
    maxSeatsPerBooking: config.MAX_SEATS_PER_BOOKING,
    seats: seats.rows.map((r) => ({
      id: r.id,
      section: r.section,
      row: r.row_label,
      number: r.seat_number,
      type: r.seat_type,
      x: r.x,
      y: r.y,
      pricePaise: r.price_paise,
      status: r.status,
    })),
  };
  await redis.set(seatMapCacheKey(showId), JSON.stringify(map), 'PX', CACHE_TTL_MS).catch(() => {});
  return map;
}
