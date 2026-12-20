-- Seating plans owned by Astrix (docs/FUTURE_FEATURES.md §1): every screen names its own seat
-- categories, marks accessible seats, groups couple and sofa seats, and says where the screen is.

-- A screen's seat categories. `code` is what seats.seat_type and a show's prices already use, so
-- pricing, holds and tickets are unchanged; this table adds the name buyers see and the rules.
CREATE TABLE seat_categories (
  screen_id        uuid NOT NULL REFERENCES screens(id),
  code             text NOT NULL,
  name             text NOT NULL,
  sort_order       int  NOT NULL DEFAULT 0,     -- display order, best first
  max_per_booking  int  CHECK (max_per_booking > 0), -- e.g. at most 2 recliners per booking; NULL = no extra limit
  PRIMARY KEY (screen_id, code)
);

ALTER TABLE screens
  ADD COLUMN screen_position text NOT NULL DEFAULT 'top' CHECK (screen_position IN ('top', 'bottom')),
  ADD COLUMN notes           text;            -- shown on the seat map, e.g. an accessibility notice

ALTER TABLE seats
  ADD COLUMN accessible boolean NOT NULL DEFAULT false,  -- wheelchair space
  ADD COLUMN companion  boolean NOT NULL DEFAULT false,  -- for someone accompanying a wheelchair user
  ADD COLUMN group_key  text;                            -- seats sharing a key are sold together (couple, sofa)
CREATE INDEX seats_group_idx ON seats(screen_id, group_key) WHERE group_key IS NOT NULL;

-- Existing screens: one category per seat type, named after it, rear-most category first.
INSERT INTO seat_categories(screen_id, code, name, sort_order)
SELECT screen_id, seat_type, initcap(replace(seat_type, '_', ' ')),
       row_number() OVER (PARTITION BY screen_id ORDER BY max(y) DESC, seat_type) - 1
FROM seats
GROUP BY screen_id, seat_type;

-- Every seat now belongs to a category its screen defines.
ALTER TABLE seats
  ADD CONSTRAINT seats_category_fk FOREIGN KEY (screen_id, seat_type) REFERENCES seat_categories(screen_id, code);
