import { Redis } from 'ioredis';
import { config } from './config.js';

// Redis holds nothing whose loss could cause a double booking: cache, pub/sub, OTPs, rate limits.
export const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });

/** Separate connection: a subscribed ioredis client can't run normal commands. */
export function createSubscriber(): Redis {
  return new Redis(config.REDIS_URL);
}
