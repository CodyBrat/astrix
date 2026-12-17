import { buildApp } from './app.js';
import { config } from './config.js';
import { migrate } from './db/migrate.js';
import { pool } from './db/pool.js';
import { redis } from './redis.js';
import { seatFeed } from './modules/inventory/live.js';

const app = await buildApp();
await migrate((m) => app.log.info(m));
await app.listen({ port: config.PORT, host: '0.0.0.0' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    await seatFeed.close();
    await pool.end();
    redis.disconnect();
    process.exit(0);
  });
}
