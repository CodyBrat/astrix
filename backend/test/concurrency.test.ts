/**
 * The guarantees in docs/HLD.md §4, tested against a real Postgres with real parallel transactions.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { redis } from '../src/redis.js';
import { holdSeats } from '../src/modules/booking/service.js';
import { handlePaymentEvent, startPayment } from '../src/modules/payment/service.js';
import { sweepExpiredHolds } from '../src/jobs/index.js';
import { createShow, createUsers, ensureDb, errCode, expireBooking } from './helpers.js';

beforeAll(ensureDb);
afterAll(async () => {
  await pool.end();
  redis.disconnect();
});

async function pay(userId: string, bookingId: string, eventId = `evt_${bookingId}`) {
  const p = await startPayment(userId, bookingId);
  const ref = (p.clientPayload as { providerRef: string }).providerRef;
  return { ref, run: () => handlePaymentEvent('mock', { eventId, type: 'payment.succeeded', providerRef: ref, amountPaise: p.amountPaise }) };
}

/** Invariant checks that must hold after any interleaving. */
async function assertInventoryConsistent(showId: string) {
  // No seat belongs to two live bookings.
  const dup = await pool.query(
    `SELECT bs.show_seat_id, count(*) FROM booking_seats bs JOIN bookings b ON b.id = bs.booking_id
     WHERE b.show_id = $1 AND b.status = 'confirmed' GROUP BY 1 HAVING count(*) > 1`,
    [showId],
  );
  expect(dup.rows).toEqual([]);
  // Every booked seat points at a confirmed booking that lists it; every confirmed booking owns exactly its seats.
  const orphans = await pool.query(
    `SELECT ss.id FROM show_seats ss
     LEFT JOIN booking_seats bs ON bs.show_seat_id = ss.id AND bs.booking_id = ss.booking_id
     LEFT JOIN bookings b ON b.id = ss.booking_id
     WHERE ss.show_id = $1 AND ss.status = 'booked' AND (bs.booking_id IS NULL OR b.status <> 'confirmed')`,
    [showId],
  );
  expect(orphans.rows).toEqual([]);
  const mismatched = await pool.query(
    `SELECT b.id FROM bookings b
     WHERE b.show_id = $1 AND b.status = 'confirmed'
       AND b.seat_count <> (SELECT count(*) FROM show_seats ss WHERE ss.booking_id = b.id AND ss.status = 'booked')`,
    [showId],
  );
  expect(mismatched.rows).toEqual([]);
}

describe('seat holds under contention', () => {
  it('200 users racing for the same 2 seats: exactly one wins', async () => {
    const { showId, seatIds } = await createShow();
    const users = await createUsers(200);
    const wanted = [seatIds[4]!, seatIds[5]!];

    const results = await Promise.allSettled(users.map((u) => holdSeats({ userId: u, showId, seatIds: wanted })));

    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(199);
    for (const r of lost) expect(errCode((r as PromiseRejectedResult).reason)).toBe('SEATS_UNAVAILABLE');

    const winner = (won[0] as PromiseFulfilledResult<{ id: string }>).value.id;
    const held = await pool.query(`SELECT hold_booking_id FROM show_seats WHERE id = ANY($1::bigint[])`, [wanted]);
    expect(held.rows.every((r) => r.hold_booking_id === winner)).toBe(true);
    // Losers left no trace.
    const pending = await pool.query(`SELECT count(*)::int AS n FROM bookings WHERE show_id = $1`, [showId]);
    expect(pending.rows[0].n).toBe(1);
  });

  it('300 users grabbing random overlapping seat sets: no seat is ever held twice, holds are all-or-nothing', async () => {
    const { showId, seatIds } = await createShow(4, 10); // 40 seats
    const users = await createUsers(300);
    const picks = users.map(() => {
      const n = 1 + Math.floor(Math.random() * 4);
      const start = Math.floor(Math.random() * (seatIds.length - n));
      return seatIds.slice(start, start + n);
    });

    const results = await Promise.allSettled(users.map((u, i) => holdSeats({ userId: u, showId, seatIds: picks[i]! })));

    const claimed = new Map<number, string>();
    for (const [i, r] of results.entries()) {
      if (r.status === 'rejected') {
        expect(errCode(r.reason)).toBe('SEATS_UNAVAILABLE');
        continue;
      }
      expect(r.value.seats.map((s: { id: number }) => s.id).sort()).toEqual([...picks[i]!].sort());
      for (const id of picks[i]!) {
        expect(claimed.has(id), `seat ${id} given to two bookings`).toBe(false);
        claimed.set(id, r.value.id);
      }
    }
    expect(claimed.size).toBeGreaterThan(0);

    const db = await pool.query(`SELECT id, hold_booking_id FROM show_seats WHERE show_id = $1 AND status = 'held'`, [showId]);
    expect(db.rowCount).toBe(claimed.size);
    for (const r of db.rows) expect(r.hold_booking_id).toBe(claimed.get(r.id));
  });

  it('same idempotency key fired 20 times concurrently creates one booking', async () => {
    const { showId, seatIds } = await createShow();
    const [user] = await createUsers(1);
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => holdSeats({ userId: user!, showId, seatIds: [seatIds[0]!], idempotencyKey: 'tap-tap-tap-1' })),
    );
    const ids = new Set(results.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<{ id: string }>).value.id));
    expect(ids.size).toBe(1);
    const n = await pool.query(`SELECT count(*)::int AS n FROM bookings WHERE user_id = $1`, [user]);
    expect(n.rows[0].n).toBe(1);
  });

  it('an expired hold is claimable by the next user even if the sweeper never ran', async () => {
    const { showId, seatIds } = await createShow();
    const [a, b] = await createUsers(2);
    const first = await holdSeats({ userId: a!, showId, seatIds: [seatIds[0]!] });
    await expect(holdSeats({ userId: b!, showId, seatIds: [seatIds[0]!] })).rejects.toMatchObject({ code: 'SEATS_UNAVAILABLE' });
    await expireBooking(first.id);
    const second = await holdSeats({ userId: b!, showId, seatIds: [seatIds[0]!] });
    expect(second.status).toBe('pending_payment');
  });
});

describe('payments racing holds', () => {
  it('late payment with seats untouched still confirms', async () => {
    const { showId, seatIds } = await createShow();
    const [u] = await createUsers(1);
    const b = await holdSeats({ userId: u!, showId, seatIds: seatIds.slice(0, 3) });
    const p = await pay(u!, b.id);
    await expireBooking(b.id);
    expect(await p.run()).toEqual({ result: 'confirmed', bookingId: b.id });
    await assertInventoryConsistent(showId);
  });

  it('late payment after someone took a seat refunds in full and frees the rest', async () => {
    const { showId, seatIds } = await createShow();
    const [a, b] = await createUsers(2);
    const slow = await holdSeats({ userId: a!, showId, seatIds: seatIds.slice(0, 3) });
    const p = await pay(a!, slow.id);
    await expireBooking(slow.id);
    await holdSeats({ userId: b!, showId, seatIds: [seatIds[1]!] }); // grabs the middle seat

    expect(await p.run()).toMatchObject({ result: 'refund', reason: 'seats_unavailable' });
    const pay1 = await pool.query(`SELECT status FROM payments WHERE booking_id = $1`, [slow.id]);
    await new Promise((r) => setTimeout(r, 100)); // immediate refund attempt runs in the background
    const pay2 = await pool.query(`SELECT status FROM payments WHERE booking_id = $1`, [slow.id]);
    expect(['refund_pending', 'refunded']).toContain(pay1.rows[0].status);
    expect(pay2.rows[0].status).toBe('refunded');
    const freed = await pool.query(`SELECT status FROM show_seats WHERE id = ANY($1::bigint[]) ORDER BY id`, [[seatIds[0], seatIds[2]]]);
    expect(freed.rows.map((r) => r.status)).toEqual(['available', 'available']);
    await assertInventoryConsistent(showId);
  });

  it('the same webhook delivered 10 times concurrently is applied once', async () => {
    const { showId, seatIds } = await createShow();
    const [u] = await createUsers(1);
    const b = await holdSeats({ userId: u!, showId, seatIds: [seatIds[0]!] });
    const p = await pay(u!, b.id, 'evt_dupe');
    const outcomes = await Promise.all(Array.from({ length: 10 }, () => p.run()));
    expect(outcomes.filter((o) => o.result === 'confirmed')).toHaveLength(1);
    expect(outcomes.filter((o) => o.result === 'duplicate')).toHaveLength(9);
    const tickets = await pool.query(`SELECT count(*)::int AS n FROM tickets WHERE booking_id = $1`, [b.id]);
    expect(tickets.rows[0].n).toBe(1);
  });

  it('two different successful payments for one booking: one confirms, the other is refunded', async () => {
    const { showId, seatIds } = await createShow();
    const [u] = await createUsers(1);
    const b = await holdSeats({ userId: u!, showId, seatIds: [seatIds[0]!] });
    const p1 = await pay(u!, b.id, 'evt_one');
    // Simulate a second order (e.g. another device) by inserting it directly.
    await pool.query(
      `INSERT INTO payments(booking_id, provider, provider_ref, status, amount_paise) VALUES ($1, 'mock', 'mock_second', 'created', $2)`,
      [b.id, b.amount.totalPaise],
    );
    const [o1, o2] = await Promise.all([
      p1.run(),
      handlePaymentEvent('mock', { eventId: 'evt_two', type: 'payment.succeeded', providerRef: 'mock_second', amountPaise: b.amount.totalPaise }),
    ]);
    expect([o1.result, o2.result].sort()).toEqual(['confirmed', 'refund']);
    await assertInventoryConsistent(showId);
  });

  it('sweeper and webhooks racing over many bookings never double-sell', async () => {
    const { showId, seatIds } = await createShow(4, 10);
    const users = await createUsers(40);
    const bookings = await Promise.all(users.map((u, i) => holdSeats({ userId: u, showId, seatIds: [seatIds[i]!] })));
    const payments = await Promise.all(bookings.map((b, i) => pay(users[i]!, b.id)));
    for (const b of bookings) await expireBooking(b.id);
    // Half the seats get re-held by newcomers while sweepers and webhooks all run at once.
    const newcomers = await createUsers(20);
    await Promise.allSettled([
      ...payments.map((p) => p.run()),
      sweepExpiredHolds(),
      sweepExpiredHolds(),
      ...newcomers.map((u, i) => holdSeats({ userId: u, showId, seatIds: [seatIds[i * 2]!] })),
    ]);
    await assertInventoryConsistent(showId);
    // Every captured payment ended either confirmed or refunded, never lost.
    const stuck = await pool.query(
      `SELECT p.id FROM payments p JOIN bookings b ON b.id = p.booking_id
       WHERE b.show_id = $1 AND NOT (p.status IN ('refund_pending', 'refunded') OR (p.status = 'succeeded' AND b.status = 'confirmed'))`,
      [showId],
    );
    expect(stuck.rows).toEqual([]);
  });
});
