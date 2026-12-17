import pino from 'pino';
import { startJobs } from './jobs/index.js';
import { pool } from './db/pool.js';
import { redis } from './redis.js';

const log = pino({ name: 'worker' });
const stop = startJobs(log);
log.info('worker started');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    stop();
    await pool.end();
    redis.disconnect();
    process.exit(0);
  });
}
