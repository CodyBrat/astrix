import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { config, isProd } from './config.js';
import { timingSafeEqual } from 'node:crypto';

/** True when a request carries the website server's key (constant-time compare). */
function isInternal(header: string | string[] | undefined): boolean {
  const key = config.INTERNAL_API_KEY;
  if (!key || typeof header !== 'string') return false;
  const a = Buffer.from(header);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}
import { redis } from './redis.js';
import { pool } from './db/pool.js';
import { AppError, forbidden, unauthorized } from './lib/errors.js';
import type { Role } from './modules/auth/service.js';
import { authRoutes } from './modules/auth/routes.js';
import { catalogAdminRoutes, catalogRoutes } from './modules/catalog/routes.js';
import { inventoryRoutes } from './modules/inventory/routes.js';
import { bookingRoutes } from './modules/booking/routes.js';
import { paymentRoutes } from './modules/payment/routes.js';
import { ticketRoutes } from './modules/ticket/routes.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role: Role };
    user: { sub: string; role: Role };
  }
}
declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireRole: (...roles: Role[]) => (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export async function buildApp(opts: { logger?: boolean } = {}) {
  const app = Fastify({
    logger: opts.logger === false ? false : { level: isProd ? 'info' : 'debug' },
    trustProxy: true,
    genReqId: () => crypto.randomUUID(),
  });

  await app.register(cors, { origin: isProd ? false : true });
  await app.register(jwt, { secret: config.JWT_SECRET });
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    redis,
    nameSpace: 'rl:',
    // the website's own server (rendering pages for everyone) is not one noisy client
    allowList: (req) => isInternal(req.headers['x-astrix-internal']),
    keyGenerator: (req) => {
      // Per user when signed in, else per IP.
      const auth = req.headers.authorization;
      if (auth?.startsWith('Bearer ')) {
        try {
          return `u:${(app.jwt.decode(auth.slice(7)) as { sub?: string } | null)?.sub ?? req.ip}`;
        } catch {
          /* fall through */
        }
      }
      return `ip:${req.ip}`;
    },
  });

  app.decorate('authenticate', async (req: FastifyRequest) => {
    try {
      await req.jwtVerify();
    } catch {
      throw unauthorized();
    }
  });
  app.decorate('requireRole', (...roles: Role[]) => async (req: FastifyRequest) => {
    if (!roles.includes(req.user.role)) throw forbidden();
  });

  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if ((err as FastifyError).statusCode === 429) {
      return reply.code(429).send({ error: { code: 'RATE_LIMITED', message: 'Too many requests' } });
    }
    const pgCode = (err as { code?: string }).code;
    if (pgCode === '23503' || pgCode === '22P02') {
      return reply.code(400).send({ error: { code: 'BAD_REFERENCE', message: 'Referenced record does not exist' } });
    }
    if (pgCode === '23505') {
      return reply.code(409).send({ error: { code: 'ALREADY_EXISTS', message: 'Already exists' } });
    }
    const status = (err as FastifyError).statusCode;
    if (status && status < 500) {
      return reply.code(status).send({ error: { code: 'BAD_REQUEST', message: err.message } });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
  });

  app.get('/health', async () => {
    await pool.query('SELECT 1');
    await redis.ping();
    return { ok: true };
  });

  await app.register(
    async (v1) => {
      await v1.register(authRoutes);
      await v1.register(catalogRoutes);
      await v1.register(catalogAdminRoutes);
      await v1.register(inventoryRoutes);
      await v1.register(bookingRoutes);
      await v1.register(paymentRoutes);
      await v1.register(ticketRoutes);
    },
    { prefix: '/v1' },
  );

  return app;
}
