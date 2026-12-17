import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parse, uuid } from '../../lib/validate.js';
import { cancelPending, getBooking, holdSeats, listBookings } from './service.js';

export async function bookingRoutes(app: FastifyInstance) {
  app.addHook('onRequest', app.authenticate);

  /** Select seats → hold them. Send an Idempotency-Key header so retries are safe. */
  app.post(
    '/shows/:id/holds',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { id } = parse(z.object({ id: uuid }), req.params);
      const body = parse(z.object({ seatIds: z.array(z.number().int().positive()).min(1) }), req.body);
      const key = parse(z.string().min(8).max(100).optional(), req.headers['idempotency-key']);
      const booking = await holdSeats({ userId: req.user.sub, showId: id, seatIds: body.seatIds, idempotencyKey: key });
      reply.code(201);
      return booking;
    },
  );

  app.get('/bookings', async (req) => listBookings(req.user.sub));

  app.get('/bookings/:id', async (req) => {
    const { id } = parse(z.object({ id: uuid }), req.params);
    return getBooking(req.user.sub, id);
  });

  app.delete('/bookings/:id/hold', async (req) => {
    const { id } = parse(z.object({ id: uuid }), req.params);
    return cancelPending(req.user.sub, id);
  });
}
