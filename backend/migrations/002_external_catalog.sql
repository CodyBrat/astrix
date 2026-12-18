-- Events imported from an outside catalogue (TMDB for films, for now) keep where they came from,
-- so a re-import updates the same row instead of adding a copy.
ALTER TABLE events
  ADD COLUMN source        text,
  ADD COLUMN external_id   text,
  ADD COLUMN backdrop_url  text,
  ADD COLUMN release_date  date,
  ADD COLUMN rating        numeric(3, 1),
  ADD COLUMN vote_count    int,
  ADD COLUMN trailer_url   text,
  ADD CONSTRAINT events_external_pair CHECK ((source IS NULL) = (external_id IS NULL));

CREATE UNIQUE INDEX events_source_external_uidx ON events(source, external_id) WHERE source IS NOT NULL;
