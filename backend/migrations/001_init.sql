-- Astrix core schema. Money is always integer paise. Timestamps are timestamptz.

CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone       text NOT NULL UNIQUE,
  name        text,
  email       text,
  role        text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin', 'staff')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ───────────── Catalog: places ─────────────
CREATE TABLE cities (
  id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name  text NOT NULL,
  slug  text NOT NULL UNIQUE,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata'
);

CREATE TABLE venues (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city_id   uuid NOT NULL REFERENCES cities(id),
  name      text NOT NULL,
  address   text,
  lat       double precision,
  lng       double precision
);
CREATE INDEX venues_city_idx ON venues(city_id);

-- A screen / auditorium / arena: one fixed seat layout.
CREATE TABLE screens (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id  uuid NOT NULL REFERENCES venues(id),
  name      text NOT NULL,
  UNIQUE (venue_id, name)
);

CREATE TABLE seats (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  screen_id   uuid NOT NULL REFERENCES screens(id),
  section     text NOT NULL DEFAULT 'MAIN',
  row_label   text NOT NULL,
  seat_number int  NOT NULL,
  seat_type   text NOT NULL DEFAULT 'standard',   -- pricing tier: standard, premium, recliner, vip...
  x           int  NOT NULL,                      -- grid position for rendering
  y           int  NOT NULL,
  UNIQUE (screen_id, section, row_label, seat_number)
);
CREATE INDEX seats_screen_idx ON seats(screen_id);

-- ───────────── Catalog: what's on ─────────────
CREATE TABLE events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind          text NOT NULL CHECK (kind IN ('movie', 'concert', 'play', 'sport', 'comedy', 'other')),
  title         text NOT NULL,
  description   text,
  duration_min  int  NOT NULL CHECK (duration_min > 0),
  language      text,
  certificate   text,
  genres        text[] NOT NULL DEFAULT '{}',
  poster_url    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shows (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id    uuid NOT NULL REFERENCES events(id),
  screen_id   uuid NOT NULL REFERENCES screens(id),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  status      text NOT NULL DEFAULT 'on_sale' CHECK (status IN ('scheduled', 'on_sale', 'cancelled')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX shows_event_starts_idx ON shows(event_id, starts_at);
CREATE INDEX shows_screen_starts_idx ON shows(screen_id, starts_at);

-- ───────────── Inventory + bookings (one DB so they change atomically) ─────────────
CREATE TABLE bookings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id),
  show_id           uuid NOT NULL REFERENCES shows(id),
  status            text NOT NULL CHECK (status IN ('pending_payment', 'confirmed', 'expired', 'cancelled')),
  seat_count        int  NOT NULL CHECK (seat_count > 0),
  subtotal_paise    bigint NOT NULL CHECK (subtotal_paise >= 0),
  fee_paise         bigint NOT NULL CHECK (fee_paise >= 0),
  total_paise       bigint NOT NULL CHECK (total_paise = subtotal_paise + fee_paise),
  currency          text NOT NULL DEFAULT 'INR',
  expires_at        timestamptz NOT NULL,
  idempotency_key   text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  confirmed_at      timestamptz,
  cancelled_at      timestamptz,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX bookings_user_idx ON bookings(user_id, created_at DESC);
CREATE INDEX bookings_pending_expiry_idx ON bookings(expires_at) WHERE status = 'pending_payment';

CREATE TABLE show_seats (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  show_id          uuid   NOT NULL REFERENCES shows(id),
  seat_id          bigint NOT NULL REFERENCES seats(id),
  price_paise      bigint NOT NULL CHECK (price_paise >= 0),
  status           text   NOT NULL DEFAULT 'available'
                     CHECK (status IN ('available', 'held', 'booked', 'blocked')),
  hold_booking_id  uuid REFERENCES bookings(id),
  hold_expires_at  timestamptz,
  booking_id       uuid REFERENCES bookings(id),
  version          int NOT NULL DEFAULT 0,
  UNIQUE (show_id, seat_id),
  -- Illegal states are unrepresentable:
  CHECK ((status = 'held')   = (hold_booking_id IS NOT NULL AND hold_expires_at IS NOT NULL)),
  CHECK ((status = 'held')   OR (hold_booking_id IS NULL AND hold_expires_at IS NULL)),
  CHECK ((status = 'booked') = (booking_id IS NOT NULL))
);
CREATE INDEX show_seats_show_idx ON show_seats(show_id);
CREATE INDEX show_seats_hold_idx ON show_seats(hold_booking_id) WHERE hold_booking_id IS NOT NULL;
CREATE INDEX show_seats_booking_idx ON show_seats(booking_id) WHERE booking_id IS NOT NULL;

CREATE TABLE booking_seats (
  booking_id    uuid   NOT NULL REFERENCES bookings(id),
  show_seat_id  bigint NOT NULL REFERENCES show_seats(id),
  price_paise   bigint NOT NULL,
  PRIMARY KEY (booking_id, show_seat_id)
);

-- ───────────── Payments ─────────────
CREATE TABLE payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id    uuid NOT NULL REFERENCES bookings(id),
  provider      text NOT NULL,
  provider_ref  text NOT NULL,
  status        text NOT NULL CHECK (status IN ('created', 'succeeded', 'failed', 'refund_pending', 'refunded')),
  amount_paise  bigint NOT NULL CHECK (amount_paise >= 0),
  failure_reason text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_ref)
);
CREATE INDEX payments_booking_idx ON payments(booking_id);
-- At most one successful payment per booking.
CREATE UNIQUE INDEX payments_one_success_idx ON payments(booking_id) WHERE status = 'succeeded';

-- Webhook de-duplication: providers retry, we act once.
CREATE TABLE payment_events (
  provider     text NOT NULL,
  event_id     text NOT NULL,
  payload      jsonb NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, event_id)
);

-- ───────────── Tickets ─────────────
CREATE TABLE tickets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id  uuid NOT NULL UNIQUE REFERENCES bookings(id),
  code        text NOT NULL UNIQUE,
  issued_at   timestamptz NOT NULL DEFAULT now(),
  scanned_at  timestamptz,
  scanned_by  uuid REFERENCES users(id)
);

-- ───────────── Transactional outbox ─────────────
CREATE TABLE outbox (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic         text NOT NULL,
  aggregate_id  text NOT NULL,
  payload       jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  published_at  timestamptz
);
CREATE INDEX outbox_unpublished_idx ON outbox(id) WHERE published_at IS NULL;
