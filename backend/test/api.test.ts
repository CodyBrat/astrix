/** End-to-end through HTTP: login → browse → seat map → hold → pay → ticket → gate scan. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { redis } from '../src/redis.js';
import { seatFeed } from '../src/modules/inventory/live.js';
import { createShow, createUser, ensureDb } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  await ensureDb();
  await redis.flushdb();
  app = await buildApp({ logger: false });
});
afterAll(async () => {
  await app.close();
  await seatFeed.close();
  await pool.end();
  redis.disconnect();
});

async function login(phone: string) {
  const req = await app.inject({ method: 'POST', url: '/v1/auth/otp/request', payload: { phone } });
  expect(req.statusCode).toBe(200);
  const res = await app.inject({ method: 'POST', url: '/v1/auth/otp/verify', payload: { phone, code: req.json().devCode } });
  expect(res.statusCode).toBe(200);
  return { authorization: `Bearer ${res.json().token}` };
}

describe('booking journey', () => {
  it('books, pays, issues a ticket that admits exactly once', async () => {
    const { showId, citySlug, eventId } = await createShow();
    const me = await login('+919800000001');

    const date = new Date(Date.now() + 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);
    const shows = await app.inject({ url: `/v1/events/${eventId}/shows?city=${citySlug}&date=${date}` });
    expect(shows.json()[0].shows[0].showId).toBe(showId);

    const map = (await app.inject({ url: `/v1/shows/${showId}/seats` })).json();
    expect(map.seats).toHaveLength(40);
    expect(map.pricing.convenienceFeePaisePerSeat).toBeGreaterThanOrEqual(0);
    const pick = map.seats.slice(0, 2).map((s: { id: number }) => s.id);

    const hold = await app.inject({
      method: 'POST', url: `/v1/shows/${showId}/holds`, headers: { ...me, 'idempotency-key': 'k-journey-1' }, payload: { seatIds: pick },
    });
    expect(hold.statusCode).toBe(201);
    const booking = hold.json();
    expect(booking.status).toBe('pending_payment');
    expect(booking.amount.totalPaise).toBe(2 * 25_000 + 2 * map.pricing.convenienceFeePaisePerSeat);

    const after = (await app.inject({ url: `/v1/shows/${showId}/seats` })).json();
    expect(after.seats.filter((s: { status: string }) => s.status === 'held')).toHaveLength(2);

    const pay = await app.inject({ method: 'POST', url: `/v1/bookings/${booking.id}/payments`, headers: me });
    expect(pay.statusCode).toBe(201);
    const done = await app.inject({
      method: 'POST', url: `/v1/payments/mock/${pay.json().clientPayload.providerRef}/complete`, payload: { outcome: 'success' },
    });
    expect(done.json()).toMatchObject({ ok: true, result: 'confirmed' });

    const confirmed = (await app.inject({ url: `/v1/bookings/${booking.id}`, headers: me })).json();
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.ticket.code).toBeTruthy();

    const staffId = await createUser('staff');
    const staff = { authorization: `Bearer ${app.jwt.sign({ sub: staffId, role: 'staff' })}` };
    const scan1 = await app.inject({ method: 'POST', url: '/v1/tickets/scan', headers: staff, payload: { code: confirmed.ticket.code } });
    expect(scan1.json()).toMatchObject({ admitted: true });
    const scan2 = await app.inject({ method: 'POST', url: '/v1/tickets/scan', headers: staff, payload: { code: confirmed.ticket.code } });
    expect(scan2.statusCode).toBe(409);
    expect(scan2.json().error.code).toBe('ALREADY_SCANNED');

    const forged = confirmed.ticket.code.slice(0, -2) + 'xx';
    const scan3 = await app.inject({ method: 'POST', url: '/v1/tickets/scan', headers: staff, payload: { code: forged } });
    expect(scan3.json().error.code).toBe('INVALID_TICKET');
  });

  it('rejects unsigned webhooks, unauthenticated holds and non-admin catalog writes', async () => {
    const { showId, seatIds } = await createShow();
    const anon = await app.inject({ method: 'POST', url: `/v1/shows/${showId}/holds`, payload: { seatIds: [seatIds[0]] } });
    expect(anon.statusCode).toBe(401);

    const hook = await app.inject({
      method: 'POST', url: '/v1/webhooks/payments/mock', headers: { 'content-type': 'application/json', 'x-signature': 'nope' },
      payload: JSON.stringify({ eventId: 'e', type: 'payment.succeeded', providerRef: 'x', amountPaise: 1 }),
    });
    expect(hook.statusCode).toBe(401);

    const me = await login('+919800000002');
    const admin = await app.inject({ method: 'POST', url: '/v1/admin/cities', headers: me, payload: { name: 'X', slug: 'x' } });
    expect(admin.statusCode).toBe(403);
  });

  it('picking new seats replaces the previous hold; conflicts report which seats were lost', async () => {
    const { showId, seatIds } = await createShow();
    const a = await login('+919800000003');
    const b = await login('+919800000004');
    const h1 = await app.inject({ method: 'POST', url: `/v1/shows/${showId}/holds`, headers: a, payload: { seatIds: [seatIds[0], seatIds[1]] } });
    const h2 = await app.inject({ method: 'POST', url: `/v1/shows/${showId}/holds`, headers: a, payload: { seatIds: [seatIds[1], seatIds[2]] } });
    expect(h2.statusCode).toBe(201);
    expect((await app.inject({ url: `/v1/bookings/${h1.json().id}`, headers: a })).json().status).toBe('cancelled');

    const clash = await app.inject({ method: 'POST', url: `/v1/shows/${showId}/holds`, headers: b, payload: { seatIds: [seatIds[0], seatIds[2]] } });
    expect(clash.statusCode).toBe(409);
    expect(clash.json().error).toMatchObject({ code: 'SEATS_UNAVAILABLE', details: { unavailableSeatIds: [seatIds[2]] } });

    const cancel = await app.inject({ method: 'DELETE', url: `/v1/bookings/${h2.json().id}/hold`, headers: a });
    expect(cancel.json().status).toBe('cancelled');
    const retry = await app.inject({ method: 'POST', url: `/v1/shows/${showId}/holds`, headers: b, payload: { seatIds: [seatIds[0], seatIds[2]] } });
    expect(retry.statusCode).toBe(201);
  });
});
