import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isProd } from '../../config.js';
import { AppError, notFound } from '../../lib/errors.js';
import { parse, uuid } from '../../lib/validate.js';
import { pool } from '../../db/pool.js';
import { getProvider, hmacHex, type PaymentEvent } from './provider.js';
import { handlePaymentEvent, startPayment } from './service.js';

const paymentEvent = z.object({
  eventId: z.string().min(1),
  type: z.enum(['payment.succeeded', 'payment.failed']),
  providerRef: z.string().min(1),
  amountPaise: z.number().int().nonnegative(),
  reason: z.string().optional(),
});

export async function paymentRoutes(app: FastifyInstance) {
  app.post('/bookings/:id/payments', { onRequest: [app.authenticate] }, async (req, reply) => {
    const { id } = parse(z.object({ id: uuid }), req.params);
    reply.code(201);
    return startPayment(req.user.sub, id);
  });

  // Webhooks get their own scope so we can keep the raw body for signature checks.
  await app.register(async (hooks) => {
    hooks.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));

    hooks.post('/webhooks/payments/:provider', async (req) => {
      const { provider: name } = parse(z.object({ provider: z.string() }), req.params);
      const provider = getProvider(name);
      if (!provider) throw notFound('Provider');
      const raw = req.body as string;
      if (!provider.verifyWebhook(raw, req.headers['x-signature'] as string | undefined)) {
        throw new AppError(401, 'BAD_SIGNATURE', 'Invalid webhook signature');
      }
      const event = parse(paymentEvent, JSON.parse(raw));
      const outcome = await handlePaymentEvent(provider.name, event);
      req.log.info({ provider: name, eventId: event.eventId, outcome }, 'payment webhook');
      return { ok: true, ...outcome };
    });
  });

  // Development only: plays the gateway's part — "the customer paid / was declined" — by sending
  // a correctly signed webhook through the real webhook endpoint.
  if (!isProd) {
    app.post('/payments/mock/:ref/complete', async (req) => {
      const { ref } = parse(z.object({ ref: z.string() }), req.params);
      const { outcome } = parse(z.object({ outcome: z.enum(['success', 'failure']).default('success') }), req.body ?? {});
      const p = await pool.query('SELECT amount_paise FROM payments WHERE provider = $1 AND provider_ref = $2', ['mock', ref]);
      if (!p.rows[0]) throw notFound('Payment');
      const event: PaymentEvent = {
        eventId: `evt_${randomUUID()}`,
        type: outcome === 'success' ? 'payment.succeeded' : 'payment.failed',
        providerRef: ref,
        amountPaise: Number(p.rows[0].amount_paise),
        ...(outcome === 'failure' ? { reason: 'card_declined' } : {}),
      };
      const body = JSON.stringify(event);
      const res = await app.inject({
        method: 'POST',
        url: `${app.prefix}/webhooks/payments/mock`,
        headers: { 'content-type': 'application/json', 'x-signature': hmacHex(body) },
        payload: body,
      });
      return res.json();
    });
  }
}
