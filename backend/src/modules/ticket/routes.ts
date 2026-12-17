import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parse, uuid } from '../../lib/validate.js';
import { scanTicket } from './service.js';

export async function ticketRoutes(app: FastifyInstance) {
  app.post('/tickets/scan', { onRequest: [app.authenticate, app.requireRole('staff', 'admin')] }, async (req) => {
    const body = parse(z.object({ code: z.string().min(10).max(4000), showId: uuid.optional() }), req.body);
    return scanTicket(body.code, req.user.sub, body.showId);
  });
}
