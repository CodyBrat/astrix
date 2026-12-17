import { randomUUID } from 'node:crypto';
import { pool } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import * as catalog from '../src/modules/catalog/service.js';

let migrated = false;
export async function ensureDb() {
  if (!migrated) {
    await migrate(() => {});
    migrated = true;
  }
}

let phoneSeq = 0;
export async function createUser(role: 'customer' | 'admin' | 'staff' = 'customer'): Promise<string> {
  const phone = `+91${Date.now().toString().slice(-6)}${String(++phoneSeq).padStart(4, '0')}`;
  const { rows } = await pool.query(`INSERT INTO users(phone, role) VALUES ($1, $2) RETURNING id`, [phone, role]);
  return rows[0].id;
}

export async function createUsers(n: number): Promise<string[]> {
  const batch = randomUUID();
  const phones = Array.from({ length: n }, (_, i) => `test:${batch}:${i}`);
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO users(phone) SELECT unnest($1::text[]) RETURNING id`,
    [phones],
  );
  return rows.map((r) => r.id);
}

/** A fresh on-sale show with `rows × perRow` seats at ₹250 each. Returns show id and its show_seat ids. */
export async function createShow(rows = 4, perRow = 10) {
  const tag = randomUUID().slice(0, 8);
  const city = await catalog.createCity({ name: `City ${tag}`, slug: `city-${tag}` });
  const venue = await catalog.createVenue({ cityId: city.id, name: `Venue ${tag}` });
  const screen = await catalog.createScreen({
    venueId: venue.id,
    name: 'S1',
    rows: Array.from({ length: rows }, (_, i) => ({ label: String.fromCharCode(65 + i), count: perRow, seatType: 'standard' })),
  });
  const event = await catalog.createEvent({ kind: 'movie', title: `Film ${tag}`, durationMin: 120 });
  const show = await catalog.createShow({
    eventId: event.id,
    screenId: screen.id,
    startsAt: new Date(Date.now() + 86_400_000),
    prices: { standard: 25_000 },
  });
  const seats = await pool.query<{ id: number }>('SELECT id FROM show_seats WHERE show_id = $1 ORDER BY id', [show.id]);
  return { showId: show.id as string, citySlug: city.slug as string, eventId: event.id as string, seatIds: seats.rows.map((r) => r.id) };
}

/** Pretend time passed: make a booking's hold lapse. */
export async function expireBooking(bookingId: string) {
  await pool.query(`UPDATE bookings SET expires_at = now() - interval '1 minute' WHERE id = $1`, [bookingId]);
  await pool.query(`UPDATE show_seats SET hold_expires_at = now() - interval '1 minute' WHERE hold_booking_id = $1`, [bookingId]);
}

export function errCode(err: unknown): string | undefined {
  return (err as { code?: string }).code;
}
