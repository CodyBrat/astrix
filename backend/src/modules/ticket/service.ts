import { createHmac, timingSafeEqual } from 'node:crypto';
import type pg from 'pg';
import { config } from '../../config.js';
import { pool } from '../../db/pool.js';
import { AppError, conflict } from '../../lib/errors.js';

const sign = (data: string) => createHmac('sha256', config.TICKET_SIGNING_SECRET).update(data).digest('base64url');

/**
 * Ticket code = base64url(payload).signature. The payload carries enough to show "who/where/which
 * seats" at the gate; the signature proves we issued it. (Phase 3: Ed25519 so gate devices can
 * verify offline with only a public key.)
 */
export async function issueTicket(db: pg.PoolClient, bookingId: string, showId: string): Promise<string> {
  const seats = await db.query<{ label: string }>(
    `SELECT s.row_label || s.seat_number AS label
     FROM booking_seats bs JOIN show_seats ss ON ss.id = bs.show_seat_id JOIN seats s ON s.id = ss.seat_id
     WHERE bs.booking_id = $1 ORDER BY s.row_label, s.seat_number`,
    [bookingId],
  );
  const payload = Buffer.from(
    JSON.stringify({ v: 1, b: bookingId, s: showId, seats: seats.rows.map((r) => r.label) }),
  ).toString('base64url');
  const code = `${payload}.${sign(payload)}`;
  await db.query('INSERT INTO tickets(booking_id, code) VALUES ($1, $2) ON CONFLICT (booking_id) DO NOTHING', [
    bookingId,
    code,
  ]);
  return code;
}

export function verifyTicketCode(code: string): { b: string; s: string; seats: string[] } {
  const [payload, sig] = code.split('.');
  if (!payload || !sig) throw new AppError(400, 'INVALID_TICKET', 'Malformed ticket');
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new AppError(400, 'INVALID_TICKET', 'Ticket signature invalid');
  }
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
}

/** Gate scan. Single entry is enforced by a conditional UPDATE: two gates scanning at once, one wins. */
export async function scanTicket(code: string, staffId: string, showId?: string) {
  const data = verifyTicketCode(code);
  if (showId && data.s !== showId) throw conflict('WRONG_SHOW', 'Ticket is for a different show');

  const { rows } = await pool.query(
    `UPDATE tickets t SET scanned_at = now(), scanned_by = $2
     FROM bookings b
     WHERE t.code = $1 AND b.id = t.booking_id AND b.status = 'confirmed' AND t.scanned_at IS NULL
     RETURNING t.scanned_at`,
    [code, staffId],
  );
  if (rows[0]) return { admitted: true, bookingId: data.b, seats: data.seats, scannedAt: rows[0].scanned_at };

  const existing = await pool.query(
    `SELECT t.scanned_at, b.status FROM tickets t JOIN bookings b ON b.id = t.booking_id WHERE t.code = $1`,
    [code],
  );
  const t = existing.rows[0];
  if (!t) throw new AppError(404, 'TICKET_NOT_FOUND', 'Ticket not found');
  if (t.status !== 'confirmed') throw conflict('BOOKING_NOT_VALID', `Booking is ${t.status}`);
  throw conflict('ALREADY_SCANNED', 'Ticket already used', { scannedAt: t.scanned_at });
}
