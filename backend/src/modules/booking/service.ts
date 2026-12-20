import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { config } from '../../config.js';
import { pool, tx, type Db } from '../../db/pool.js';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors.js';
import { emit } from '../../lib/outbox.js';
import { publishSeatChanges, type SeatChange } from '../inventory/live.js';

const MAX_PENDING_HOLDS_PER_USER = 3;

export interface HoldInput {
  userId: string;
  showId: string;
  seatIds: number[];
  idempotencyKey?: string;
}

/**
 * Holds seats for a user: creates a pending_payment booking and moves every requested seat to
 * 'held' in ONE transaction, or holds nothing at all. See docs/HLD.md §4.2.
 */
export async function holdSeats(input: HoldInput) {
  const seatIds = [...new Set(input.seatIds)].sort((a, b) => a - b);
  if (seatIds.length !== input.seatIds.length) throw badRequest('Duplicate seat ids');
  if (seatIds.length === 0 || seatIds.length > config.MAX_SEATS_PER_BOOKING) {
    throw badRequest(`Select between 1 and ${config.MAX_SEATS_PER_BOOKING} seats`);
  }

  // Idempotent retry (double tap, flaky network): return the booking created by the first attempt.
  if (input.idempotencyKey) {
    const existing = await findByIdempotencyKey(input.userId, input.idempotencyKey);
    if (existing) return getBooking(input.userId, existing);
  }

  const bookingId = randomUUID();
  const changes: SeatChange[] = [];
  try {
    await tx(async (db) => {
      const show = await db.query<{ status: string; starts_at: Date }>(
        'SELECT status, starts_at FROM shows WHERE id = $1',
        [input.showId],
      );
      if (!show.rows[0]) throw notFound('Show');
      if (show.rows[0].status !== 'on_sale' || show.rows[0].starts_at <= new Date()) {
        throw conflict('SHOW_NOT_ON_SALE', 'This show is not open for booking');
      }
      await checkSeatPlanRules(db, input.showId, seatIds);

      // Picking new seats replaces this user's previous hold on the same show (released in this
      // same transaction, so if the new hold fails the old one is kept).
      const prev = await db.query<{ id: string }>(
        `SELECT id FROM bookings WHERE user_id = $1 AND show_id = $2 AND status = 'pending_payment' FOR UPDATE`,
        [input.userId, input.showId],
      );
      for (const b of prev.rows) {
        const released = await releaseHeldSeats(db, b.id);
        await db.query(`UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [b.id]);
        await emit(db, 'booking.cancelled', b.id, { bookingId: b.id, reason: 'replaced' });
        changes.push(...released.map((id) => ({ id, status: 'available' as const })));
      }

      const others = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM bookings
         WHERE user_id = $1 AND status = 'pending_payment' AND expires_at > now()`,
        [input.userId],
      );
      if (others.rows[0]!.n >= MAX_PENDING_HOLDS_PER_USER) {
        throw new AppError(429, 'TOO_MANY_HOLDS', 'Finish or cancel your other pending bookings first');
      }

      const expiresAt = new Date(Date.now() + config.HOLD_TTL_SECONDS * 1000);
      await db.query(
        `INSERT INTO bookings(id, user_id, show_id, status, seat_count, subtotal_paise, fee_paise, total_paise,
                              expires_at, idempotency_key)
         VALUES ($1, $2, $3, 'pending_payment', $4, 0, 0, 0, $5, $6)`,
        [bookingId, input.userId, input.showId, seatIds.length, expiresAt, input.idempotencyKey ?? null],
      );

      // The core: atomically claim every free seat we asked for, skipping (not waiting on)
      // rows another transaction is claiming right now.
      const held = await db.query<{ id: number; price_paise: number }>(
        `WITH target AS (
           SELECT id FROM show_seats
           WHERE show_id = $1 AND id = ANY($2::bigint[])
             AND (status = 'available' OR (status = 'held' AND hold_expires_at < now()))
           ORDER BY id
           FOR UPDATE SKIP LOCKED
         )
         UPDATE show_seats s
         SET status = 'held', hold_booking_id = $3, hold_expires_at = $4, version = s.version + 1
         FROM target WHERE s.id = target.id
         RETURNING s.id, s.price_paise`,
        [input.showId, seatIds, bookingId, expiresAt],
      );

      if (held.rowCount !== seatIds.length) {
        const got = new Set(held.rows.map((r) => r.id));
        throw conflict('SEATS_UNAVAILABLE', 'Some seats were just taken. Please pick again.', {
          unavailableSeatIds: seatIds.filter((id) => !got.has(id)),
        });
      }

      const subtotal = held.rows.reduce((sum, r) => sum + r.price_paise, 0);
      const fee = config.CONVENIENCE_FEE_PAISE_PER_SEAT * seatIds.length;
      await db.query(
        `INSERT INTO booking_seats(booking_id, show_seat_id, price_paise)
         SELECT $1, * FROM unnest($2::bigint[], $3::bigint[])`,
        [bookingId, held.rows.map((r) => r.id), held.rows.map((r) => r.price_paise)],
      );
      await db.query(`UPDATE bookings SET subtotal_paise = $2::bigint, fee_paise = $3::bigint, total_paise = $2::bigint + $3::bigint WHERE id = $1`, [
        bookingId,
        subtotal,
        fee,
      ]);
      await emit(db, 'booking.held', bookingId, { bookingId, showId: input.showId, seatIds, expiresAt });
      changes.push(...held.rows.map((r) => ({ id: r.id, status: 'held' as const })));
    });
  } catch (err) {
    // Two concurrent requests with the same idempotency key: the loser returns the winner's booking.
    if (input.idempotencyKey && (err as pg.DatabaseError).code === '23505') {
      const existing = await findByIdempotencyKey(input.userId, input.idempotencyKey);
      if (existing) return getBooking(input.userId, existing);
    }
    throw err;
  }

  await publishSeatChanges(input.showId, dedupeChanges(changes));
  return getBooking(input.userId, bookingId);
}

/** User abandons checkout. Only pending bookings; confirmed ones go through the refund policy (phase 3). */
export async function cancelPending(userId: string, bookingId: string) {
  let showId = '';
  const released = await tx(async (db) => {
    const b = await lockBooking(db, bookingId);
    if (!b || b.user_id !== userId) throw notFound('Booking');
    if (b.status !== 'pending_payment') throw conflict('NOT_CANCELLABLE', `Booking is ${b.status}`);
    showId = b.show_id;
    const ids = await releaseHeldSeats(db, bookingId);
    await db.query(`UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [bookingId]);
    await emit(db, 'booking.cancelled', bookingId, { bookingId, reason: 'user' });
    return ids;
  });
  await publishSeatChanges(showId, released.map((id) => ({ id, status: 'available' })));
  return getBooking(userId, bookingId);
}

// ───────────── Helpers used by payment + jobs ─────────────

export interface LockedBooking {
  id: string;
  user_id: string;
  show_id: string;
  status: 'pending_payment' | 'confirmed' | 'expired' | 'cancelled';
  seat_count: number;
  total_paise: number;
  expires_at: Date;
}

export async function lockBooking(db: pg.PoolClient, id: string): Promise<LockedBooking | undefined> {
  const { rows } = await db.query<LockedBooking>(
    `SELECT id, user_id, show_id, status, seat_count, total_paise, expires_at FROM bookings WHERE id = $1 FOR UPDATE`,
    [id],
  );
  return rows[0];
}

/**
 * The screen's own rules for a selection: no more seats of a category than it allows per booking,
 * and couple or sofa seats only as a whole group. Seat ids not in this show are left to the claim
 * step, which reports them as unavailable.
 */
async function checkSeatPlanRules(db: Db, showId: string, seatIds: number[]) {
  const picked = await db.query<{ id: number; code: string; name: string; max: number | null; group_key: string | null; screen_id: string }>(
    `SELECT ss.id, s.seat_type AS code, c.name, c.max_per_booking AS max, s.group_key, s.screen_id
       FROM show_seats ss
       JOIN seats s ON s.id = ss.seat_id
       JOIN seat_categories c ON c.screen_id = s.screen_id AND c.code = s.seat_type
      WHERE ss.show_id = $1 AND ss.id = ANY($2::bigint[])`,
    [showId, seatIds],
  );

  const perCategory = new Map<string, { name: string; max: number | null; n: number }>();
  for (const r of picked.rows) {
    const c = perCategory.get(r.code) ?? { name: r.name, max: r.max, n: 0 };
    c.n++;
    perCategory.set(r.code, c);
  }
  for (const [code, c] of perCategory) {
    if (c.max != null && c.n > c.max) {
      throw new AppError(400, 'CATEGORY_LIMIT', `You can book at most ${c.max} ${c.name} seat${c.max === 1 ? '' : 's'} at a time`, {
        category: code, max: c.max,
      });
    }
  }

  const groups = [...new Set(picked.rows.map((r) => r.group_key).filter((g): g is string => g !== null))];
  if (!groups.length) return;
  const members = await db.query<{ id: number; group_key: string }>(
    `SELECT ss.id, s.group_key FROM show_seats ss JOIN seats s ON s.id = ss.seat_id
      WHERE ss.show_id = $1 AND s.screen_id = $2 AND s.group_key = ANY($3::text[])`,
    [showId, picked.rows[0]!.screen_id, groups],
  );
  const chosen = new Set(seatIds);
  const missing = members.rows.filter((m) => !chosen.has(m.id)).map((m) => m.id);
  if (missing.length) {
    throw new AppError(400, 'INCOMPLETE_GROUP', 'Couple and sofa seats are booked together. Pick every seat in the group.', {
      missingSeatIds: missing.sort((a, b) => a - b),
    });
  }
}

/** Returns seats still held by this booking to the pool. Seats someone else re-claimed are untouched. */
export async function releaseHeldSeats(db: Db, bookingId: string): Promise<number[]> {
  const { rows } = await db.query<{ id: number }>(
    `UPDATE show_seats SET status = 'available', hold_booking_id = NULL, hold_expires_at = NULL, version = version + 1
     WHERE hold_booking_id = $1 AND status = 'held' RETURNING id`,
    [bookingId],
  );
  return rows.map((r) => r.id);
}

/**
 * Converts this booking's holds to 'booked' if, and only if, it still holds ALL its seats.
 * Deliberately no expiry check: a lapsed hold nobody else claimed is still ours (HLD §4.3).
 * Returns the seat ids on success, or null (having changed nothing) if any seat was lost.
 */
export async function convertHoldsToBooked(db: pg.PoolClient, booking: LockedBooking): Promise<number[] | null> {
  const stillHeld = await db.query<{ id: number }>(
    `SELECT id FROM show_seats WHERE hold_booking_id = $1 AND status = 'held' ORDER BY id FOR UPDATE`,
    [booking.id],
  );
  if (stillHeld.rowCount !== booking.seat_count) return null;
  await db.query(
    `UPDATE show_seats SET status = 'booked', booking_id = $1, hold_booking_id = NULL, hold_expires_at = NULL,
            version = version + 1
     WHERE hold_booking_id = $1 AND status = 'held'`,
    [booking.id],
  );
  return stillHeld.rows.map((r) => r.id);
}

function dedupeChanges(changes: SeatChange[]): SeatChange[] {
  const last = new Map<number, SeatChange>();
  for (const c of changes) last.set(c.id, c); // later change wins (release then re-hold → held)
  return [...last.values()];
}

async function findByIdempotencyKey(userId: string, key: string): Promise<string | null> {
  const { rows } = await pool.query<{ id: string }>(
    'SELECT id FROM bookings WHERE user_id = $1 AND idempotency_key = $2',
    [userId, key],
  );
  return rows[0]?.id ?? null;
}

// ───────────── Reads ─────────────

export async function getBooking(userId: string, bookingId: string) {
  const { rows } = await pool.query(
    `SELECT b.*, e.title AS event_title, e.kind AS event_kind, sh.starts_at, v.name AS venue_name, sc.name AS screen_name,
            t.code AS ticket_code, t.scanned_at
     FROM bookings b
     JOIN shows sh ON sh.id = b.show_id JOIN events e ON e.id = sh.event_id
     JOIN screens sc ON sc.id = sh.screen_id JOIN venues v ON v.id = sc.venue_id
     LEFT JOIN tickets t ON t.booking_id = b.id
     WHERE b.id = $1 AND b.user_id = $2`,
    [bookingId, userId],
  );
  const b = rows[0];
  if (!b) throw notFound('Booking');
  const seats = await pool.query(
    `SELECT bs.show_seat_id AS id, s.section, s.row_label AS row, s.seat_number AS number, s.seat_type AS type,
            bs.price_paise AS "pricePaise"
     FROM booking_seats bs JOIN show_seats ss ON ss.id = bs.show_seat_id JOIN seats s ON s.id = ss.seat_id
     WHERE bs.booking_id = $1 ORDER BY s.section, s.row_label, s.seat_number`,
    [bookingId],
  );
  const payments = await pool.query(
    `SELECT id, provider, status, amount_paise AS "amountPaise", failure_reason AS "failureReason", created_at AS "createdAt"
     FROM payments WHERE booking_id = $1 ORDER BY created_at`,
    [bookingId],
  );
  return {
    id: b.id,
    status: b.status,
    showId: b.show_id,
    event: { title: b.event_title, kind: b.event_kind },
    startsAt: b.starts_at,
    venue: b.venue_name,
    screen: b.screen_name,
    seats: seats.rows,
    amount: { currency: b.currency, subtotalPaise: b.subtotal_paise, feePaise: b.fee_paise, totalPaise: b.total_paise },
    expiresAt: b.status === 'pending_payment' ? b.expires_at : null,
    createdAt: b.created_at,
    confirmedAt: b.confirmed_at,
    ticket: b.ticket_code ? { code: b.ticket_code, scannedAt: b.scanned_at } : null,
    payments: payments.rows,
  };
}

export async function listBookings(userId: string) {
  const { rows } = await pool.query(
    `SELECT b.id, b.status, b.seat_count AS "seatCount", b.total_paise AS "totalPaise", b.created_at AS "createdAt",
            e.title AS "eventTitle", sh.starts_at AS "startsAt", v.name AS venue
     FROM bookings b JOIN shows sh ON sh.id = b.show_id JOIN events e ON e.id = sh.event_id
     JOIN screens sc ON sc.id = sh.screen_id JOIN venues v ON v.id = sc.venue_id
     WHERE b.user_id = $1 AND b.status IN ('pending_payment', 'confirmed')
     ORDER BY b.created_at DESC LIMIT 100`,
    [userId],
  );
  return rows;
}
