# Astrix: High-Level Design

A ticketing platform for movies, concerts, sports, plays and comedy, in the same space as BookMyShow and District, built to fix the things they're known to get wrong:

| Known pain on incumbents | What Astrix does instead |
|---|---|
| Site/app falls over on mega on-sales (e.g. the Coldplay India sale, Sept 2024) | **Virtual waiting room** admits users at a rate the inventory tier can absorb; everything behind it is sized for the admitted rate, not the raw crowd |
| You tap a seat that someone else took seconds ago | **Live seat map** pushed over SSE: seat state changes reach every open seat map in well under a second |
| Money taken, booking failed, refund "in 5-7 days" | **Payment-after-expiry is handled explicitly**: if your hold expired but nobody took the seat, you still get it; if they did, an automatic refund is issued at once and tracked to completion |
| Fees appear only at checkout | **Fees shown up front**, in the seat map response |
| Bots and scalpers hoard seats | Per-user hold caps, rate limits, queue tokens bound to the user, and (later) a capped-price resale market |
| QR tickets need connectivity at the gate | **Signed QR tickets**: verifiable offline with the public key; single-use enforced when the gate syncs |

---

## 1. Requirements

### Functional
1. Browse by city: events (movies, concerts, ...), venues, shows by date.
2. See a show's seat map with live availability and prices.
3. Select up to N seats → seats are **held** for a short window (default 8 min).
4. Pay → booking **confirmed**, ticket issued. Pay fails/hold lapses → seats released.
5. Cancel / refund per policy.
6. Admins/partners manage venues, layouts, events, shows and pricing.
7. Gate staff scan tickets; each ticket admits once.

### Non-functional
| Property | Target |
|---|---|
| **Correctness** | **Zero double-bookings. Ever.** This one beats availability. |
| Availability | 99.95% for browse; booking path degrades to a queue rather than failing |
| Latency | Browse p99 < 200 ms (mostly CDN/cache); hold p99 < 300 ms |
| Peak load | Mega on-sale: ~1M users arriving within minutes for one event of ~50-100k seats |
| Hold fairness | First valid request for a seat wins; no seat is held by two users at once |

### Back-of-envelope
- 50M MAU, ~1.5M bookings/day on average, peaks ~10x on Friday evenings → ~200 bookings/s peak normal.
- Read:write ≈ 100:1 (people browse a lot more than they buy) → reads must be served from cache/CDN.
- Mega on-sale: 1M users, 60k seats. Without a queue that's ~1M hold attempts in the first minute on ~60k rows. With a waiting room admitting ~2-5k users/s, the inventory DB sees a few thousand single-row conditional updates per second, which one Postgres primary handles comfortably.
- Storage: show_seats is the big table. 10k screens × ~250 seats × ~5 shows/day ≈ 12.5M rows/day → partitioned by show date, old partitions archived.

---

## 2. Architecture

```
            ┌──────────── CDN (posters, static catalog JSON, web app) ────────────┐
Clients ──► │ Edge / WAF / bot mitigation                                          │
            └──────────────────────────────┬──────────────────────────────────────┘
                                           ▼
                                  API Gateway / LB
                     (auth, rate limits, waiting-room token check)
                                           │
   ┌──────────────┬──────────────┬─────────┼──────────┬──────────────┬─────────────┐
   ▼              ▼              ▼         ▼          ▼              ▼             ▼
 Identity     Catalog         Search   Inventory   Booking        Payment      Waiting
 (OTP, JWT)   (events,        (Open-   (seat map,  (orchestrates  (gateway     Room
              venues, shows)  Search)  holds)      hold→pay→      adapters,    (admission
                                                   confirm)       webhooks)    queue)
   │              │              ▲         │          │              │             │
   └──────┬───────┘              │         └────┬─────┘              │             │
          ▼                      │              ▼                    │             ▼
     Postgres (catalog)    CDC / outbox   Postgres (inventory +      │          Redis
                                │          bookings: SOURCE OF       │          (ZSET queue)
                                │          TRUTH for seats)          │
                                │              │                     │
                                ▼              ▼                     ▼
                         Event bus (Redis Streams now → Kafka at scale)
                                │
             ┌──────────────────┼──────────────────┬──────────────────┐
             ▼                  ▼                  ▼                  ▼
       Notifications      Ticket issuing      Analytics /         Search indexer
       (SMS, email,       (signed QR, PDF,    pricing signals
        WhatsApp, push)    wallet passes)
```

### Why a modular monolith first
The code is organised as independent modules (`auth`, `catalog`, `inventory`, `booking`, `payment`, `ticket`) that talk to each other only through service functions and events. They deploy as **one API process + one worker process** today. Splitting into services later is a deployment change, not a rewrite. Running ten microservices on day one buys distributed-transaction problems before there's any traffic to justify them.

The one boundary that matters early: **inventory + bookings share one database** so that seat state and booking state change in one ACID transaction. That's the core of the double-booking guarantee.

---

## 3. Data model (core)

```
cities ─< venues ─< screens ─< seats            (physical layout, rarely changes)
events ─< shows >─ screens                      (an event playing on a screen at a time)
shows ─< show_seats >─ seats                    (per-show inventory row: price + status)
users ─< bookings ─< booking_seats >─ show_seats
bookings ─< payments ;  payment_events (webhook dedupe)
bookings ─ tickets
outbox                                          (transactional events)
```

`show_seats` is the hot table:

| column | meaning |
|---|---|
| `status` | `available` · `held` · `booked` · `blocked` |
| `hold_booking_id` | which pending booking holds it (when `held`) |
| `hold_expires_at` | when the hold lapses |
| `booking_id` | owning confirmed booking (when `booked`) |
| `version` | bumped on every change (cache invalidation, debugging) |

CHECK constraints make illegal states unrepresentable, e.g. `status='held'` ⇔ hold fields set.

---

## 4. Seat concurrency (the important part)

### 4.1 Where the lock lives
Many public "Design BookMyShow" write-ups hold seats with a Redis lock (`SETNX seat:{id}`) and then write the booking to the database. That has two sources of truth: Redis can say "held by A" while the DB says something else after a failover, a TTL racing a slow payment, or a crash between the two writes.

**Astrix makes Postgres the only authority for seat state.** A hold is a conditional `UPDATE` on `show_seats` inside the same transaction that creates the booking. Redis is used for things where losing data is harmless: caching the seat map, pub/sub for live updates, rate limits and the waiting room.

### 4.2 Taking a hold: all-or-nothing, no waiting, no deadlocks

```sql
WITH target AS (
  SELECT id FROM show_seats
  WHERE show_id = $show AND id = ANY($seat_ids)
    AND (status = 'available'
         OR (status = 'held' AND hold_expires_at < now()))   -- lazy expiry
  ORDER BY id
  FOR UPDATE SKIP LOCKED                                     -- never wait on a rival
)
UPDATE show_seats s
SET status = 'held', hold_booking_id = $booking, hold_expires_at = $exp, version = version + 1
FROM target WHERE s.id = target.id
RETURNING s.id;
```

If the number of rows returned is not the number of seats requested, the transaction **rolls back** and the user gets `409 SEATS_UNAVAILABLE` with the seats that were lost. Properties:

- **No double hold.** Row locks plus the re-checked `WHERE` (Postgres re-evaluates it on the locked row) mean exactly one transaction can move a seat out of `available`.
- **All-or-nothing.** You never end up holding 3 of the 4 seats you asked for.
- **No lock waits, no deadlocks.** `SKIP LOCKED` means a seat being taken by someone else right now counts as unavailable; we don't queue behind them. Fast failure is the right UX during a rush.
- **Expiry needs no timer to be correct.** An expired hold counts as available to the next person. The background sweeper only tidies up and emits events; if it's down, nothing is double-sold.

### 4.3 Confirming after payment

```sql
UPDATE show_seats
SET status = 'booked', booking_id = $booking, hold_booking_id = NULL, hold_expires_at = NULL
WHERE hold_booking_id = $booking AND status = 'held';
```

Note there is **no `hold_expires_at > now()` check**. If the hold expired but nobody else took the seat, the seat is still ours and the late payment succeeds. Only if `rowcount < seat_count` (someone else claimed a seat after expiry) do we refund. This removes most "money debited, booking failed" cases.

The booking row is locked `FOR UPDATE` first, so a webhook and the sweeper can't both act on the same booking.

### 4.4 Other races and how they're closed

| Race | Defence |
|---|---|
| User double-taps "Proceed" | `Idempotency-Key` header, unique `(user_id, idempotency_key)` on bookings: the retry returns the original booking |
| Payment gateway sends the same webhook twice | `payment_events(provider, event_id)` unique; second insert is a no-op |
| Webhook arrives while sweeper expires the booking | Both lock the booking row; whoever's second sees the new status and does nothing / refunds |
| Two API instances run the sweeper | Sweeper selects with `FOR UPDATE SKIP LOCKED`, so each pending booking is handled by one instance |
| One user hoards seats across tabs | A new hold on a show releases that user's previous pending hold on the same show; per-booking seat cap |
| Event published but transaction rolled back (or the reverse) | **Transactional outbox**: events are rows written in the same transaction, relayed to the bus afterwards |
| Gate scans same QR twice | `UPDATE tickets SET scanned_at = now() WHERE id = $1 AND scanned_at IS NULL`; 0 rows = already used |

### 4.5 Scaling the hot path
1. **Waiting room in front** (below) caps the admitted rate.
2. **Seat-map reads never hit the primary**: Redis cache with a ~2s TTL, invalidated on every seat change, plus SSE deltas so clients rarely re-fetch.
3. **Partition `show_seats`** by show date; shard by `show_id` across Postgres clusters (Citus or app-level) once a single primary is saturated. A show's seats always live together, so the hold transaction never crosses shards.
4. Short transactions: a hold is two statements and one commit.

---

## 5. Virtual waiting room (mega on-sales)

Turned on per event by ops (or automatically when the hold rate crosses a threshold).

1. Client hits event page → `POST /queue/{event}/join` → user added to Redis `ZSET queue:{event}` scored by arrival time (randomised within the pre-sale window so refresh-spam gives no advantage).
2. An admitter job moves the first K users per second into `admitted:{event}` and issues a short-lived signed **access token** bound to the user ID.
3. Gateway requires a valid token for seat-map and hold endpoints of that event.
4. Clients poll (or SSE) their position and ETA.
5. K is tuned to what inventory can absorb; when seats run out, the queue closes and remaining users are told immediately instead of waiting.

---

## 6. Booking lifecycle

```
           hold (seats → held)
   ┌──────────────────────────────┐
   │                              ▼
 (none) ──────────────►  PENDING_PAYMENT ──payment ok──► CONFIRMED ──► (ticket issued)
                           │      │                         │
            user cancels   │      │ expires (sweeper)       │ cancel per policy
                           ▼      ▼                         ▼
                      CANCELLED  EXPIRED               CANCELLED (+refund)
                                   │
                    late payment ok & seats lost ──► refund issued
```

---

## 7. Payments
- Provider adapters behind one interface (Razorpay / Stripe / PhonePe / a mock for dev).
- Flow: create order with the provider → client pays → provider **webhook** (HMAC-verified) is the source of truth; the client's "success" redirect is only a hint.
- Amounts are integers in the smallest unit (paise). No floats anywhere near money.
- Reconciliation job (later) compares provider settlement reports with our payments table daily.

## 8. Tickets
- On confirm, issue a ticket whose code is `base64url(payload) + "." + signature`, signed with a server key (HMAC now, Ed25519 later so gates verify with only the public key, offline).
- Gate scan marks it used atomically (see 4.4).

## 9. Read path, search & caching
- Catalog is read-heavy and changes rarely → cached in Redis + CDN with short TTLs and explicit purge on admin edits.
- Search (title, artist, venue, genre, language, fuzzy) on OpenSearch fed from the outbox/CDC. Not in phase 1.

## 10. Observability & ops
- Structured JSON logs (pino) with request IDs; RED metrics per route; traces through hold → payment → confirm.
- Alerts that matter: hold-conflict rate, webhook failures, refund backlog, outbox lag, sweeper lag.

## 11. Security
- Phone OTP login → short-lived JWT access token (refresh tokens later).
- OTPs stored hashed in Redis with TTL and attempt limits.
- Role-based admin routes; webhook HMAC verification; per-IP and per-user rate limits.

---

## 12. Build plan

| Phase | Scope |
|---|---|
| **1 (this one)** | Backend core: auth, catalog + admin, seat map, holds, bookings, mock payments + webhooks, refunds-on-race, sweeper, outbox, tickets + gate scan, live seat SSE, concurrency test suite |
| 2 | Frontend (web): browse, seat map, checkout |
| 3 | Waiting room, real payment gateway, notifications |
| 4 | Search, offers/coupons, partner dashboard, analytics |
| 5 | Resale marketplace, dynamic pricing, wallet passes |
