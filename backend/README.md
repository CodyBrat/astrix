# Astrix backend

Node 22+ · TypeScript · Fastify 5 · PostgreSQL 17 · Redis. Design rationale: [../docs/HLD.md](../docs/HLD.md).

## Run it

```bash
cp .env.example .env
npm install
npm run infra:up      # Postgres :5433 + Redis :6380, data in .data/ (or: docker compose up -d)
npm run db:seed       # migrates + sample cities, venues, events, shows
npm run dev           # API on :4000
npm run worker        # background jobs (hold sweeper, outbox relay, refunds), in a second terminal
npm test              # 12 tests incl. the concurrency suite (uses database astrix_test)
```

Seeded logins (request an OTP; outside production the response includes `devCode`):
admin `+910000000001`, gate staff `+910000000002`. Any other phone number signs up as a customer.

## Layout

```
migrations/          plain SQL, applied in order on boot
src/
  app.ts             Fastify setup: auth, rate limits, error format, /v1 routes
  server.ts          API entry      worker.ts   jobs entry
  db/                pool + tx() helper, migration runner
  lib/               errors, validation, outbox
  modules/
    auth/            phone OTP → JWT
    catalog/         cities, venues, screens + seat layouts, events, shows (admin + public)
    inventory/       seat map (cached), live seat updates (SSE over Redis pub/sub)
    booking/         holds, cancel, reads; the concurrency-critical SQL lives here
    payment/         provider adapter interface, mock gateway, webhooks, refunds
    ticket/          signed ticket codes, single-use gate scan
  jobs/              sweeper, outbox relay, refund retries
test/                concurrency.test.ts (the guarantees), api.test.ts (HTTP journey)
```

## API (v1)

All errors: `{ "error": { "code", "message", "details?" } }`. Money is integer paise.

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/v1/auth/otp/request` | – | `{ phone }` (E.164) |
| POST | `/v1/auth/otp/verify` | – | `{ phone, code }` → `{ token, user }` |
| GET/PATCH | `/v1/me` | user | profile |
| GET | `/v1/cities` | – | |
| GET | `/v1/cities/:slug/events?kind=` | – | events with upcoming shows |
| GET | `/v1/events/:id` | – | |
| GET | `/v1/events/:id/shows?city=&date=YYYY-MM-DD` | – | grouped by venue, with price range + availability |
| GET | `/v1/shows/:id/seats` | – | seat map with prices, fees, status |
| GET | `/v1/shows/:id/seats/stream` | – | SSE: `event: seats` deltas |
| POST | `/v1/shows/:id/holds` | user | `{ seatIds }`, header `Idempotency-Key`. 409 `SEATS_UNAVAILABLE` lists lost seats |
| GET | `/v1/bookings` · `/v1/bookings/:id` | user | |
| DELETE | `/v1/bookings/:id/hold` | user | abandon checkout |
| POST | `/v1/bookings/:id/payments` | user | creates/re-uses gateway order |
| POST | `/v1/webhooks/payments/:provider` | HMAC `x-signature` | gateway → us |
| POST | `/v1/payments/mock/:ref/complete` | dev only | `{ outcome: success\|failure }` simulates the gateway |
| POST | `/v1/tickets/scan` | staff/admin | `{ code, showId? }` admits once |
| POST | `/v1/admin/{cities,venues,screens,events,shows}` | admin | catalog management |

## What the tests prove

Against real Postgres with real parallel transactions:
- 200 users racing for the same 2 seats → exactly 1 booking, 199 clean `409`s, no leftovers.
- 300 users grabbing random overlapping seat sets → no seat held twice, every hold all-or-nothing.
- 20 concurrent requests with one idempotency key → one booking.
- Expired holds are claimable without the sweeper running.
- Late payment, seats untouched → confirmed. Late payment, a seat re-sold → full refund, other seats freed.
- Same webhook ×10 concurrently → applied once, one ticket.
- Two captured payments for one booking → one confirms, one refunds.
- Sweepers, webhooks and new holds all racing → inventory invariants hold; no captured payment is left unresolved.
