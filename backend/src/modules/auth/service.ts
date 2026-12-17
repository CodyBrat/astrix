import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { pool } from '../../db/pool.js';
import { redis } from '../../redis.js';
import { AppError, unauthorized } from '../../lib/errors.js';

const OTP_TTL_S = 300;
const MAX_VERIFY_ATTEMPTS = 5;
const MAX_REQUESTS_PER_10_MIN = 5;

const hash = (s: string) => createHash('sha256').update(s).digest();

export type Role = 'customer' | 'admin' | 'staff';
export interface User {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  role: Role;
}

/** Generates an OTP and stores only its hash. Returns the code so the caller can send it via SMS. */
export async function requestOtp(phone: string): Promise<string> {
  const rlKey = `otp:rl:${phone}`;
  const count = await redis.incr(rlKey);
  if (count === 1) await redis.expire(rlKey, 600);
  if (count > MAX_REQUESTS_PER_10_MIN) throw new AppError(429, 'TOO_MANY_OTP_REQUESTS', 'Try again later');

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await redis
    .multi()
    .set(`otp:${phone}`, hash(code).toString('hex'), 'EX', OTP_TTL_S)
    .del(`otp:tries:${phone}`)
    .exec();
  return code;
}

export async function verifyOtp(phone: string, code: string): Promise<User> {
  const triesKey = `otp:tries:${phone}`;
  const tries = await redis.incr(triesKey);
  if (tries === 1) await redis.expire(triesKey, OTP_TTL_S);
  if (tries > MAX_VERIFY_ATTEMPTS) {
    await redis.del(`otp:${phone}`);
    throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Request a new code');
  }

  const stored = await redis.get(`otp:${phone}`);
  if (!stored || !timingSafeEqual(Buffer.from(stored, 'hex'), hash(code))) throw unauthorized('Invalid or expired code');
  await redis.del(`otp:${phone}`, triesKey); // single use

  const { rows } = await pool.query<User>(
    `INSERT INTO users(phone) VALUES ($1)
     ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone
     RETURNING id, phone, name, email, role`,
    [phone],
  );
  return rows[0]!;
}

export async function getUser(id: string): Promise<User | null> {
  const { rows } = await pool.query<User>('SELECT id, phone, name, email, role FROM users WHERE id = $1', [id]);
  return rows[0] ?? null;
}

export async function updateProfile(id: string, patch: { name?: string; email?: string }): Promise<User> {
  const { rows } = await pool.query<User>(
    `UPDATE users SET name = COALESCE($2, name), email = COALESCE($3, email)
     WHERE id = $1 RETURNING id, phone, name, email, role`,
    [id, patch.name ?? null, patch.email ?? null],
  );
  return rows[0]!;
}
