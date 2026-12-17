import pg from 'pg';
import { config } from '../config.js';

// Return int8/numeric as JS numbers where safe. Paise amounts and identity ids stay far below 2^53.
pg.types.setTypeParser(20, (v) => Number(v));

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: config.DB_POOL_SIZE,
  // Keep every statement short: a stuck query must never pin seat rows.
  statement_timeout: 5_000,
  idle_in_transaction_session_timeout: 10_000,
});

export type Db = pg.Pool | pg.PoolClient;

/** Run fn inside a READ COMMITTED transaction; commits on success, rolls back on throw. */
export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
