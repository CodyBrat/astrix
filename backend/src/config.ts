import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  TICKET_SIGNING_SECRET: z.string().min(32),
  PAYMENT_WEBHOOK_SECRET: z.string().min(32),
  HOLD_TTL_SECONDS: z.coerce.number().int().positive().default(480),
  // A late payment is still accepted this long after the hold lapses, if nobody took the seats.
  HOLD_GRACE_SECONDS: z.coerce.number().int().nonnegative().default(120),
  MAX_SEATS_PER_BOOKING: z.coerce.number().int().positive().default(10),
  CONVENIENCE_FEE_PAISE_PER_SEAT: z.coerce.number().int().nonnegative().default(3000),
  DB_POOL_SIZE: z.coerce.number().int().positive().default(20),
  // Shared with the website's server: its catalogue and seat-map reads carry this in
  // x-astrix-internal and skip the per-address rate limit (they all come from one address).
  INTERNAL_API_KEY: z.string().optional().transform((v) => (v && v.trim().length >= 32 ? v.trim() : undefined)),
  // TMDB v3 API key or v4 read access token; only the film import script needs it.
  TMDB_API_KEY: z.string().optional().transform((v) => v?.trim() || undefined),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:', z.prettifyError(parsed.error));
  process.exit(1);
}

export const config = parsed.data;
export const isProd = config.NODE_ENV === 'production';
