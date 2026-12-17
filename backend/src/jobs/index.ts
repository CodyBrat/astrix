import { config } from '../config.js';
import { tx } from '../db/pool.js';
import { redis } from '../redis.js';
import { emit } from '../lib/outbox.js';
import { publishSeatChanges } from '../modules/inventory/live.js';
import { processRefunds } from '../modules/payment/service.js';

/**
 * Expires pending bookings whose hold (plus grace) has lapsed and frees their seats.
 * Not needed for correctness (expired holds are already claimable, HLD §4.2); it keeps the seat map
 * tidy and emits events. Safe with many workers: SKIP LOCKED gives each booking to one of them.
 */
export async function sweepExpiredHolds(batch = 500): Promise<number> {
  const released = await tx(async (db) => {
    const due = await db.query<{ id: string }>(
      `SELECT id FROM bookings
       WHERE status = 'pending_payment' AND expires_at < now() - make_interval(secs => $1)
       ORDER BY expires_at LIMIT $2 FOR UPDATE SKIP LOCKED`,
      [config.HOLD_GRACE_SECONDS, batch],
    );
    if (due.rowCount === 0) return [];
    const ids = due.rows.map((r) => r.id);
    const seats = await db.query<{ id: number; show_id: string }>(
      `UPDATE show_seats SET status = 'available', hold_booking_id = NULL, hold_expires_at = NULL, version = version + 1
       WHERE hold_booking_id = ANY($1::uuid[]) AND status = 'held' RETURNING id, show_id`,
      [ids],
    );
    await db.query(`UPDATE bookings SET status = 'expired' WHERE id = ANY($1::uuid[])`, [ids]);
    for (const id of ids) await emit(db, 'booking.expired', id, { bookingId: id });
    return seats.rows;
  });

  const byShow = new Map<string, number[]>();
  for (const s of released) byShow.set(s.show_id, [...(byShow.get(s.show_id) ?? []), s.id]);
  for (const [showId, ids] of byShow) {
    await publishSeatChanges(showId, ids.map((id) => ({ id, status: 'available' })));
  }
  return released.length;
}

export const EVENT_STREAM = 'astrix:events';

/**
 * Publishes committed outbox rows to the event stream (Redis Streams now, Kafka later).
 * At-least-once: if the commit after XADD fails, rows are re-sent, so consumers dedupe on outboxId.
 */
export async function relayOutbox(batch = 200): Promise<number> {
  return tx(async (db) => {
    const { rows } = await db.query<{ id: number; topic: string; aggregate_id: string; payload: unknown }>(
      `SELECT id, topic, aggregate_id, payload FROM outbox WHERE published_at IS NULL
       ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED`,
      [batch],
    );
    if (rows.length === 0) return 0;
    const pipe = redis.pipeline();
    for (const r of rows) {
      pipe.xadd(EVENT_STREAM, 'MAXLEN', '~', '100000', '*',
        'outboxId', String(r.id), 'topic', r.topic, 'aggregateId', r.aggregate_id, 'payload', JSON.stringify(r.payload));
    }
    const results = await pipe.exec();
    const failed = results?.find(([err]) => err);
    if (failed) throw failed[0];
    await db.query('UPDATE outbox SET published_at = now() WHERE id = ANY($1::bigint[])', [rows.map((r) => r.id)]);
    return rows.length;
  });
}

interface Job {
  name: string;
  everyMs: number;
  run: () => Promise<number>;
}

export const jobs: Job[] = [
  { name: 'sweep-holds', everyMs: 5_000, run: () => sweepExpiredHolds() },
  { name: 'relay-outbox', everyMs: 500, run: () => relayOutbox() },
  { name: 'refunds', everyMs: 30_000, run: () => processRefunds() },
];

/** Runs each job on its own loop (never overlapping itself). Returns a stop function. */
export function startJobs(log: { info: (o: object, m: string) => void; error: (o: object, m: string) => void }) {
  let stopped = false;
  const timers: NodeJS.Timeout[] = [];
  for (const job of jobs) {
    const loop = async () => {
      if (stopped) return;
      try {
        const n = await job.run();
        if (n > 0) log.info({ job: job.name, n }, 'job progressed');
      } catch (err) {
        log.error({ job: job.name, err }, 'job failed');
      }
      if (!stopped) timers.push(setTimeout(loop, job.everyMs));
    };
    void loop();
  }
  return () => {
    stopped = true;
    timers.forEach(clearTimeout);
  };
}
