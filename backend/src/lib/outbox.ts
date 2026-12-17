import type { Db } from '../db/pool.js';

/**
 * Record a domain event in the same transaction as the state change that caused it.
 * The outbox relay publishes it afterwards, so an event exists if and only if the change committed.
 */
export async function emit(db: Db, topic: string, aggregateId: string, payload: Record<string, unknown>) {
  await db.query('INSERT INTO outbox(topic, aggregate_id, payload) VALUES ($1, $2, $3)', [
    topic,
    aggregateId,
    JSON.stringify(payload),
  ]);
}
