/** Seating plans owned by Astrix: categories, accessible seats, couple and sofa groups, and their rules. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { redis } from '../src/redis.js';
import * as catalog from '../src/modules/catalog/service.js';
import { holdSeats } from '../src/modules/booking/service.js';
import { createUser, ensureDb, errCode } from './helpers.js';

beforeAll(ensureDb);
afterAll(async () => {
  await pool.end();
  redis.disconnect();
});

async function venue() {
  const tag = randomUUID().slice(0, 8);
  const city = await catalog.createCity({ name: `City ${tag}`, slug: `city-${tag}` });
  return catalog.createVenue({ cityId: city.id, name: `Venue ${tag}` });
}

/** A screen with classic rows, a recliner row (max 2 per booking) and a back row of sofas. */
async function premiumScreen() {
  const v = await venue();
  const screen = await catalog.createScreen({
    venueId: v.id,
    name: 'Audi 1',
    screenPosition: 'top',
    notes: 'Wheelchair spaces are at the end of row A.',
    categories: [
      { code: 'sofa', name: 'Sofa Rows' },
      { code: 'recliner', name: 'Recliner Rows', maxPerBooking: 2 },
      // 'classic' is left out on purpose: it gets a default category
    ],
    rows: [
      { label: 'A', count: 8, seatType: 'classic', accessible: [7, 8], companion: [6] },
      { label: 'B', count: 8, seatType: 'classic', aisleAfter: [4] },
      { label: 'C', count: 4, seatType: 'recliner' },
      { label: 'D', count: 6, seatType: 'sofa', groups: [[1, 2], [3, 4, 5, 6]] },
    ],
  });
  const event = await catalog.createEvent({ kind: 'movie', title: `Film ${randomUUID().slice(0, 8)}`, durationMin: 120 });
  const show = await catalog.createShow({
    eventId: event.id, screenId: screen.id, startsAt: new Date(Date.now() + 86_400_000),
    prices: { classic: 20_000, recliner: 60_000, sofa: 45_000 },
  });
  const seats = await pool.query<{ id: number; row: string; n: number }>(
    `SELECT ss.id, s.row_label AS row, s.seat_number AS n FROM show_seats ss JOIN seats s ON s.id = ss.seat_id
      WHERE ss.show_id = $1 ORDER BY s.y, s.x`,
    [show.id],
  );
  const seat = (row: string, n: number) => seats.rows.find((s) => s.row === row && s.n === n)!.id;
  return { screen, showId: show.id as string, seat };
}

describe('creating a screen', () => {
  it('stores categories in order, fills in missing ones, and marks accessible, companion and grouped seats', async () => {
    const { screen } = await premiumScreen();
    const cats = await pool.query(
      'SELECT code, name, sort_order, max_per_booking FROM seat_categories WHERE screen_id = $1 ORDER BY sort_order',
      [screen.id],
    );
    expect(cats.rows).toEqual([
      { code: 'sofa', name: 'Sofa Rows', sort_order: 0, max_per_booking: null },
      { code: 'recliner', name: 'Recliner Rows', sort_order: 1, max_per_booking: 2 },
      { code: 'classic', name: 'Classic', sort_order: 2, max_per_booking: null },
    ]);

    const s = await pool.query(
      'SELECT screen_position, notes FROM screens WHERE id = $1',
      [screen.id],
    );
    expect(s.rows[0]).toEqual({ screen_position: 'top', notes: 'Wheelchair spaces are at the end of row A.' });

    const flags = await pool.query(
      `SELECT row_label || seat_number AS seat, accessible, companion, group_key FROM seats
        WHERE screen_id = $1 AND (accessible OR companion OR group_key IS NOT NULL) ORDER BY y, x`,
      [screen.id],
    );
    expect(flags.rows.map((r) => [r.seat, r.accessible, r.companion, r.group_key])).toEqual([
      ['A6', false, true, null],
      ['A7', true, false, null],
      ['A8', true, false, null],
      ['D1', false, false, 'MAIN/D/1'],
      ['D2', false, false, 'MAIN/D/1'],
      ['D3', false, false, 'MAIN/D/3'],
      ['D4', false, false, 'MAIN/D/3'],
      ['D5', false, false, 'MAIN/D/3'],
      ['D6', false, false, 'MAIN/D/3'],
    ]);
  });

  it('rejects layouts with seats out of range, overlapping groups or repeated rows, and writes nothing', async () => {
    const v = await venue();
    const bad = [
      { rows: [{ label: 'A', count: 4, seatType: 'x', accessible: [5] }] },
      { rows: [{ label: 'A', count: 4, seatType: 'x', groups: [[1, 2], [2, 3]] }] },
      { rows: [{ label: 'A', count: 4, seatType: 'x', groups: [[1]] }] },
      { rows: [{ label: 'A', count: 4, seatType: 'x' }, { label: 'A', count: 4, seatType: 'x' }] },
      { rows: [{ label: 'A', count: 4, seatType: 'x' }], categories: [{ code: 'x', name: 'X' }, { code: 'x', name: 'Y' }] },
    ];
    for (const layout of bad) {
      await expect(catalog.createScreen({ venueId: v.id, name: `Bad ${randomUUID().slice(0, 6)}`, ...layout })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    const written = await pool.query('SELECT count(*)::int AS n FROM screens WHERE venue_id = $1', [v.id]);
    expect(written.rows[0].n).toBe(0);
  });

  it('every existing seat belongs to a category of its own screen', async () => {
    const orphans = await pool.query(
      `SELECT s.id FROM seats s LEFT JOIN seat_categories c ON c.screen_id = s.screen_id AND c.code = s.seat_type WHERE c.code IS NULL LIMIT 1`,
    );
    expect(orphans.rows).toEqual([]);
  });
});

describe('holding seats under the screen rules', () => {
  it('allows up to the category limit and refuses more, holding nothing', async () => {
    const { showId, seat } = await premiumScreen();
    const user = await createUser();

    await expect(holdSeats({ userId: user, showId, seatIds: [seat('C', 1), seat('C', 2), seat('C', 3)] }))
      .rejects.toMatchObject({ code: 'CATEGORY_LIMIT', details: { category: 'recliner', max: 2 } });
    const held = await pool.query(`SELECT count(*)::int AS n FROM show_seats WHERE show_id = $1 AND status = 'held'`, [showId]);
    expect(held.rows[0].n).toBe(0);

    // two recliners plus classic seats is fine: the limit is per category
    const ok = await holdSeats({ userId: user, showId, seatIds: [seat('C', 1), seat('C', 2), seat('B', 1), seat('B', 2), seat('B', 3)] });
    expect(ok.status).toBe('pending_payment');
  });

  it('sells couple and sofa seats only as a whole group', async () => {
    const { showId, seat } = await premiumScreen();
    const user = await createUser();

    try {
      await holdSeats({ userId: user, showId, seatIds: [seat('D', 3), seat('D', 4)] });
      expect.unreachable();
    } catch (err) {
      expect(errCode(err)).toBe('INCOMPLETE_GROUP');
      expect((err as { details: { missingSeatIds: number[] } }).details.missingSeatIds).toEqual([seat('D', 5), seat('D', 6)].sort((a, b) => a - b));
    }

    const couple = await holdSeats({ userId: user, showId, seatIds: [seat('D', 1), seat('D', 2)] });
    expect(couple.status).toBe('pending_payment');
    const sofa = await holdSeats({ userId: user, showId, seatIds: [seat('D', 3), seat('D', 4), seat('D', 5), seat('D', 6)] });
    expect(sofa.status).toBe('pending_payment');
  });
});
