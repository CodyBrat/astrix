import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parse, uuid } from '../../lib/validate.js';
import * as catalog from './service.js';

const slug = z.string().regex(/^[a-z0-9-]+$/);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const eventKind = z.enum(['movie', 'concert', 'play', 'sport', 'comedy', 'other']);

export async function catalogRoutes(app: FastifyInstance) {
  app.get('/cities', async () => catalog.listCities());

  app.get('/cities/:slug/events', async (req) => {
    const { slug: s } = parse(z.object({ slug }), req.params);
    const { kind } = parse(z.object({ kind: eventKind.optional() }), req.query);
    return catalog.listEventsInCity(s, kind);
  });

  app.get('/events/:id', async (req) => {
    const { id } = parse(z.object({ id: uuid }), req.params);
    return catalog.getEvent(id);
  });

  app.get('/events/:id/shows', async (req) => {
    const { id } = parse(z.object({ id: uuid }), req.params);
    const q = parse(z.object({ city: slug, date: localDate }), req.query);
    return catalog.listShows(id, q.city, q.date);
  });
}

export async function catalogAdminRoutes(app: FastifyInstance) {
  app.addHook('onRequest', app.authenticate);
  app.addHook('onRequest', app.requireRole('admin'));

  app.post('/admin/cities', async (req, reply) => {
    const body = parse(z.object({ name: z.string().min(1), slug, timezone: z.string().optional() }), req.body);
    reply.code(201);
    return catalog.createCity(body);
  });

  app.post('/admin/venues', async (req, reply) => {
    const body = parse(
      z.object({
        cityId: uuid,
        name: z.string().min(1),
        address: z.string().optional(),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      }),
      req.body,
    );
    reply.code(201);
    return catalog.createVenue(body);
  });

  app.post('/admin/screens', async (req, reply) => {
    const body = parse(
      z.object({
        venueId: uuid,
        name: z.string().min(1),
        rows: z
          .array(
            z.object({
              label: z.string().min(1).max(5),
              count: z.number().int().min(1).max(500),
              seatType: z.string().min(1),
              section: z.string().optional(),
              aisleAfter: z.array(z.number().int().positive()).optional(),
              offset: z.number().int().min(0).optional(),
              accessible: z.array(z.number().int().positive()).optional(),
              companion: z.array(z.number().int().positive()).optional(),
              groups: z.array(z.array(z.number().int().positive()).min(2).max(10)).optional(),
            }),
          )
          .min(1)
          .max(500),
        categories: z
          .array(z.object({ code: z.string().min(1), name: z.string().min(1).max(60), maxPerBooking: z.number().int().positive().optional() }))
          .max(20)
          .optional(),
        screenPosition: z.enum(['top', 'bottom']).optional(),
        notes: z.string().max(500).optional(),
      }),
      req.body,
    );
    reply.code(201);
    return catalog.createScreen(body);
  });

  app.post('/admin/events', async (req, reply) => {
    const body = parse(
      z.object({
        kind: eventKind,
        title: z.string().min(1),
        description: z.string().optional(),
        durationMin: z.number().int().positive(),
        language: z.string().optional(),
        certificate: z.string().optional(),
        genres: z.array(z.string()).optional(),
        posterUrl: z.url().optional(),
      }),
      req.body,
    );
    reply.code(201);
    return catalog.createEvent(body);
  });

  app.post('/admin/shows', async (req, reply) => {
    const body = parse(
      z.object({
        eventId: uuid,
        screenId: uuid,
        startsAt: z.coerce.date(),
        // seat type → price in paise, e.g. { "standard": 25000, "recliner": 60000 }
        prices: z.record(z.string(), z.number().int().nonnegative()),
      }),
      req.body,
    );
    reply.code(201);
    return catalog.createShow(body);
  });
}
