import { pool, tx } from '../../db/pool.js';
import { conflict, notFound } from '../../lib/errors.js';
import { emit } from '../../lib/outbox.js';
import { convertHoldsToBooked, lockBooking, releaseHeldSeats } from '../booking/service.js';
import { publishSeatChanges, type SeatChange } from '../inventory/live.js';
import { issueTicket } from '../ticket/service.js';
import { defaultProvider, getProvider, type PaymentEvent } from './provider.js';

/**
 * Starts (or resumes) payment for a pending booking. The gateway call happens outside any
 * transaction: never hold row locks across a network call.
 */
export async function startPayment(userId: string, bookingId: string) {
  const { rows } = await pool.query(
    `SELECT id, user_id, status, total_paise, currency, expires_at FROM bookings WHERE id = $1`,
    [bookingId],
  );
  const b = rows[0];
  if (!b || b.user_id !== userId) throw notFound('Booking');
  if (b.status !== 'pending_payment') throw conflict('NOT_PAYABLE', `Booking is ${b.status}`);
  if (b.expires_at.getTime() <= Date.now()) throw conflict('HOLD_EXPIRED', 'Your seat hold has expired. Please select seats again.');

  // Re-use an open order so a user re-opening checkout doesn't create a second chargeable order.
  const open = await pool.query(
    `SELECT id, provider, provider_ref FROM payments WHERE booking_id = $1 AND status = 'created' ORDER BY created_at DESC LIMIT 1`,
    [bookingId],
  );
  if (open.rows[0]) {
    const p = open.rows[0];
    return { paymentId: p.id, provider: p.provider, amountPaise: b.total_paise, clientPayload: { providerRef: p.provider_ref } };
  }

  const order = await defaultProvider.createOrder({ bookingId, amountPaise: b.total_paise, currency: b.currency });
  const ins = await pool.query(
    `INSERT INTO payments(booking_id, provider, provider_ref, status, amount_paise) VALUES ($1, $2, $3, 'created', $4) RETURNING id`,
    [bookingId, defaultProvider.name, order.providerRef, b.total_paise],
  );
  return { paymentId: ins.rows[0].id, provider: defaultProvider.name, amountPaise: b.total_paise, clientPayload: order.clientPayload };
}

export type WebhookOutcome =
  | { result: 'duplicate' }
  | { result: 'ignored'; reason: string }
  | { result: 'failed' }
  | { result: 'confirmed'; bookingId: string }
  | { result: 'refund'; bookingId: string; reason: string };

/**
 * Applies a verified gateway event exactly once. The webhook, not the client redirect, is the
 * source of truth for "money captured".
 */
export async function handlePaymentEvent(provider: string, ev: PaymentEvent): Promise<WebhookOutcome> {
  const seatPublish: { showId: string; changes: SeatChange[] } = { showId: '', changes: [] };

  const outcome = await tx<WebhookOutcome>(async (db) => {
    const fresh = await db.query(
      `INSERT INTO payment_events(provider, event_id, payload) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [provider, ev.eventId, JSON.stringify(ev)],
    );
    if (fresh.rowCount === 0) return { result: 'duplicate' };

    const pr = await db.query(
      `SELECT id, booking_id, status, amount_paise FROM payments WHERE provider = $1 AND provider_ref = $2 FOR UPDATE`,
      [provider, ev.providerRef],
    );
    const payment = pr.rows[0];
    if (!payment) return { result: 'ignored', reason: 'unknown_payment' };
    if (payment.status !== 'created') return { result: 'ignored', reason: `payment_already_${payment.status}` };

    if (ev.type === 'payment.failed') {
      await db.query(`UPDATE payments SET status = 'failed', failure_reason = $2, updated_at = now() WHERE id = $1`, [
        payment.id,
        ev.reason ?? 'declined',
      ]);
      // The hold stays: the user can retry payment until it lapses.
      return { result: 'failed' };
    }

    // Money was captured. From here on, every path either confirms the booking or refunds.
    const booking = (await lockBooking(db, payment.booking_id))!;
    const refund = async (reason: string): Promise<WebhookOutcome> => {
      await db.query(`UPDATE payments SET status = 'refund_pending', failure_reason = $2, updated_at = now() WHERE id = $1`, [
        payment.id,
        reason,
      ]);
      await emit(db, 'payment.refund_requested', payment.id, { paymentId: payment.id, bookingId: booking.id, reason });
      return { result: 'refund', bookingId: booking.id, reason };
    };

    if (ev.amountPaise !== Number(payment.amount_paise)) return refund('amount_mismatch');
    if (booking.status === 'confirmed') return refund('duplicate_payment');

    // Works for expired/cancelled bookings too: their seats were released, so this returns null.
    const seats = await convertHoldsToBooked(db, booking);

    if (!seats) {
      // Some seat was re-sold after our hold lapsed. Give back the rest and refund in full.
      const released = await releaseHeldSeats(db, booking.id);
      if (booking.status === 'pending_payment') {
        await db.query(`UPDATE bookings SET status = 'expired' WHERE id = $1`, [booking.id]);
      }
      seatPublish.showId = booking.show_id;
      seatPublish.changes = released.map((id) => ({ id, status: 'available' }));
      return refund('seats_unavailable');
    }

    await db.query(`UPDATE payments SET status = 'succeeded', updated_at = now() WHERE id = $1`, [payment.id]);
    await db.query(`UPDATE bookings SET status = 'confirmed', confirmed_at = now() WHERE id = $1`, [booking.id]);
    await issueTicket(db, booking.id, booking.show_id);
    await emit(db, 'booking.confirmed', booking.id, { bookingId: booking.id, userId: booking.user_id, showId: booking.show_id });
    seatPublish.showId = booking.show_id;
    seatPublish.changes = seats.map((id) => ({ id, status: 'booked' }));
    return { result: 'confirmed', bookingId: booking.id };
  });

  await publishSeatChanges(seatPublish.showId, seatPublish.changes);
  if (outcome.result === 'refund') void processRefunds().catch(() => {});
  return outcome;
}

/**
 * Pushes pending refunds to the gateway. Called right after a refund is decided and periodically
 * by the worker (retries). Gateway refunds are idempotent per payment on real providers.
 */
export async function processRefunds(limit = 50): Promise<number> {
  let done = 0;
  for (let i = 0; i < limit; i++) {
    // One payment per transaction, row-locked with SKIP LOCKED, so two workers never refund the
    // same payment. Holding a lock on a payments row during the gateway call is fine: no seat
    // rows are involved.
    const progressed = await tx(async (db) => {
      const { rows } = await db.query(
        `SELECT id, provider, provider_ref, amount_paise FROM payments
         WHERE status = 'refund_pending'
         ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
      );
      const p = rows[0];
      if (!p) return false;
      const provider = getProvider(p.provider);
      const res = provider ? await provider.refund({ providerRef: p.provider_ref, amountPaise: Number(p.amount_paise) }) : { ok: false };
      if (!res.ok) {
        // Push to the back of the queue; retried on a later run.
        await db.query(`UPDATE payments SET updated_at = now() WHERE id = $1`, [p.id]);
        return false;
      }
      await db.query(`UPDATE payments SET status = 'refunded', updated_at = now() WHERE id = $1`, [p.id]);
      await emit(db, 'payment.refunded', p.id, { paymentId: p.id });
      done++;
      return true;
    });
    if (!progressed) break;
  }
  return done;
}
