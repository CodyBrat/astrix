import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parse, uuid } from '../../lib/validate.js';
import { getSeatMap } from './service.js';
import { seatFeed } from './live.js';

export async function inventoryRoutes(app: FastifyInstance) {
  app.get('/shows/:id/seats', async (req) => {
    const { id } = parse(z.object({ id: uuid }), req.params);
    return getSeatMap(id);
  });

  /**
   * Server-Sent Events stream of seat status changes for one show.
   * Client flow: open the stream, then GET /seats, then apply deltas. Deltas carry the
   * full new status of each seat, so applying one twice is harmless.
   */
  app.get('/shows/:id/seats/stream', async (req, reply) => {
    const { id } = parse(z.object({ id: uuid }), req.params);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');

    const unsubscribe = await seatFeed.subscribe(id, (msg) => res.write(`event: seats\ndata: ${msg}\n\n`));
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 15_000);
    req.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });
}
