import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isProd } from '../../config.js';
import { parse } from '../../lib/validate.js';
import { notFound } from '../../lib/errors.js';
import { getUser, requestOtp, updateProfile, verifyOtp } from './service.js';

// E.164, e.g. +919876543210
const phone = z.string().regex(/^\+[1-9]\d{7,14}$/, 'Use E.164 format, e.g. +919876543210');

export async function authRoutes(app: FastifyInstance) {
  app.post(
    '/auth/otp/request',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const body = parse(z.object({ phone }), req.body);
      const code = await requestOtp(body.phone);
      // TODO(phase 3): send via SMS provider. Until then the code is returned outside production.
      req.log.info({ phone: body.phone }, 'otp issued');
      return isProd ? { sent: true } : { sent: true, devCode: code };
    },
  );

  app.post(
    '/auth/otp/verify',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req) => {
      const body = parse(z.object({ phone, code: z.string().regex(/^\d{6}$/) }), req.body);
      const user = await verifyOtp(body.phone, body.code);
      const token = app.jwt.sign({ sub: user.id, role: user.role }, { expiresIn: '12h' });
      return { token, user };
    },
  );

  app.get('/me', { onRequest: [app.authenticate] }, async (req) => {
    const user = await getUser(req.user.sub);
    if (!user) throw notFound('User');
    return user;
  });

  app.patch('/me', { onRequest: [app.authenticate] }, async (req) => {
    const body = parse(z.object({ name: z.string().min(1).max(100).optional(), email: z.email().optional() }), req.body);
    return updateProfile(req.user.sub, body);
  });
}
