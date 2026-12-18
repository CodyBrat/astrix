/**
 * Real films for the dev catalogue, from TMDB: what is in Indian cinemas now, with posters, backdrops,
 * runtime, genres, the Indian certificate and the trailer. Each film becomes (or updates) one event, and
 * the Astrix cinema screens are programmed with them for the next 7 days.
 *
 *   npm run db:seed:tmdb               (needs TMDB_API_KEY in .env: a v3 API key or a v4 read token)
 *
 * Safe to re-run. Films are matched on their TMDB id. Future shows that nobody has booked are
 * cancelled for the sample films and for films that have left cinemas, which frees their screens.
 * Shows with bookings or held seats are never touched.
 *
 * Data and images: "This product uses the TMDB API but is not endorsed or certified by TMDB."
 * TMDB's terms ask for that credit wherever the data is shown (the site footer carries it).
 */
import { pool } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { redis } from '../redis.js';
import { config } from '../config.js';
import * as catalog from '../modules/catalog/service.js';

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const MAX_FILMS = 20;
const DAYS = 7;

// ───────────── TMDB client ─────────────

const key = config.TMDB_API_KEY;
if (!key) {
  console.error('TMDB_API_KEY is not set. Add it to backend/.env (a v3 API key or a v4 read access token from themoviedb.org).');
  process.exit(1);
}
// v4 read access tokens are JWTs and go in a header; v3 keys go in the query string.
const isToken = key.startsWith('eyJ');

async function tmdb<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (!isToken) url.searchParams.set('api_key', key!);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { accept: 'application/json', ...(isToken ? { authorization: `Bearer ${key}` } : {}) } });
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    if (res.status === 401) throw new Error('TMDB rejected the key (401). Check TMDB_API_KEY in backend/.env.');
    if (!res.ok) throw new Error(`TMDB ${path} failed: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }
}

interface ListMovie { id: number; title: string; poster_path: string | null; popularity: number; original_language: string }
interface Detail {
  id: number;
  title: string;
  overview: string;
  runtime: number | null;
  release_date: string;
  original_language: string;
  poster_path: string | null;
  backdrop_path: string | null;
  vote_average: number;
  vote_count: number;
  genres: { name: string }[];
  release_dates?: { results: { iso_3166_1: string; release_dates: { certification: string; type: number }[] }[] };
  videos?: { results: { site: string; type: string; key: string; official: boolean }[] };
}

const languageName = new Intl.DisplayNames(['en'], { type: 'language' });

/** India's certificate as printed on a ticket: "UA 13+" and "U/A13+" become "UA13+". */
function certificate(d: Detail): string | undefined {
  const india = d.release_dates?.results.find((r) => r.iso_3166_1 === 'IN');
  const cert = india?.release_dates.map((r) => r.certification.trim()).find(Boolean);
  return cert ? cert.replace(/[\s/]+/g, '').toUpperCase() : undefined;
}

function trailer(d: Detail): string | undefined {
  const vids = (d.videos?.results ?? []).filter((v) => v.site === 'YouTube' && v.type === 'Trailer');
  const pick = vids.find((v) => v.official) ?? vids[0];
  return pick ? `https://www.youtube.com/watch?v=${pick.key}` : undefined;
}

/** Films in Indian cinemas now, most popular first. */
async function nowPlaying(): Promise<ListMovie[]> {
  const seen = new Map<number, ListMovie>();
  for (let page = 1; page <= 3; page++) {
    const r = await tmdb<{ results: ListMovie[]; total_pages: number }>('/movie/now_playing', { region: 'IN', language: 'en-IN', page: String(page) });
    for (const m of r.results) if (m.poster_path && !seen.has(m.id)) seen.set(m.id, m);
    if (page >= r.total_pages) break;
  }
  return [...seen.values()].sort((a, b) => b.popularity - a.popularity).slice(0, MAX_FILMS);
}

// ───────────── events ─────────────

async function upsertFilm(d: Detail): Promise<{ id: string; durationMin: number; title: string }> {
  const durationMin = d.runtime && d.runtime > 0 ? d.runtime : 130;
  const values = {
    title: d.title,
    description: d.overview || null,
    durationMin,
    language: languageName.of(d.original_language) ?? d.original_language,
    certificate: certificate(d) ?? null,
    genres: d.genres.map((g) => g.name),
    poster: d.poster_path ? `${IMG}/w500${d.poster_path}` : null,
    backdrop: d.backdrop_path ? `${IMG}/w1280${d.backdrop_path}` : null,
    release: d.release_date || null,
    rating: d.vote_count > 0 ? Math.round(d.vote_average * 10) / 10 : null,
    votes: d.vote_count,
    trailer: trailer(d) ?? null,
  };
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO events(kind, title, description, duration_min, language, certificate, genres, poster_url,
                        source, external_id, backdrop_url, release_date, rating, vote_count, trailer_url)
     VALUES ('movie', $1, $2, $3, $4, $5, $6, $7, 'tmdb', $8, $9, $10, $11, $12, $13)
     ON CONFLICT (source, external_id) WHERE source IS NOT NULL DO UPDATE SET
       title = EXCLUDED.title, description = EXCLUDED.description, duration_min = EXCLUDED.duration_min,
       language = EXCLUDED.language, certificate = EXCLUDED.certificate, genres = EXCLUDED.genres,
       poster_url = EXCLUDED.poster_url, backdrop_url = EXCLUDED.backdrop_url, release_date = EXCLUDED.release_date,
       rating = EXCLUDED.rating, vote_count = EXCLUDED.vote_count, trailer_url = EXCLUDED.trailer_url
     RETURNING id`,
    [values.title, values.description, values.durationMin, values.language, values.certificate, values.genres, values.poster,
     String(d.id), values.backdrop, values.release, values.rating, values.votes, values.trailer],
  );
  return { id: rows[0]!.id, durationMin, title: d.title };
}

/**
 * Cancel future shows of the given films where no seat is held or booked and no booking exists.
 * Returns how many were cancelled.
 */
async function retireShows(where: string, params: unknown[]): Promise<number> {
  const { rowCount } = await pool.query(
    `UPDATE shows sh SET status = 'cancelled'
      WHERE sh.status = 'on_sale' AND sh.starts_at > now()
        AND sh.event_id IN (SELECT id FROM events e WHERE e.kind = 'movie' AND (${where}))
        AND NOT EXISTS (SELECT 1 FROM show_seats ss WHERE ss.show_id = sh.id AND ss.status IN ('held', 'booked'))
        AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.show_id = sh.id)`,
    params,
  );
  return rowCount ?? 0;
}

// ───────────── showtimes ─────────────

/** A local IST wall-clock time n days from today. */
function ist(daysAhead: number, hh: number, mm: number): Date {
  const istNow = new Date(Date.now() + 330 * 60_000);
  const d = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + daysAhead, hh, mm));
  return new Date(d.getTime() - 330 * 60_000);
}

const TIER_PRICE: Record<string, number> = { standard: 24000, premium: 34000, recliner: 65000 };

let created = 0;
async function programme(screenId: string, films: { id: string; durationMin: number }[], prices: Record<string, number>) {
  for (let day = 0; day < DAYS; day++) {
    let minute = 9 * 60 + 30 + (day % 3) * 15;
    let i = day;
    while (minute < 23 * 60 + 15) {
      const film = films[i % films.length]!;
      const startsAt = ist(day, Math.floor(minute / 60), minute % 60);
      if (startsAt > new Date()) {
        try {
          await catalog.createShow({ eventId: film.id, screenId, startsAt, prices });
          created++;
        } catch (err) {
          if ((err as { code?: string }).code !== 'SHOW_OVERLAP') throw err;
        }
      }
      minute = Math.ceil((minute + film.durationMin + 25) / 15) * 15; // film, cleaning and ads, next quarter hour
      i++;
    }
  }
}

async function main() {
  await migrate(() => {});

  const list = await nowPlaying();
  if (!list.length) throw new Error('TMDB returned no films now playing in India.');
  console.log(`TMDB: ${list.length} films now playing in India`);

  const films = [];
  for (const m of list) {
    const d = await tmdb<Detail>(`/movie/${m.id}`, { language: 'en-IN', append_to_response: 'release_dates,videos' });
    films.push(await upsertFilm(d));
  }
  const tmdbIds = list.map((m) => String(m.id));

  // free the cinema screens: the sample films, and TMDB films no longer in cinemas
  const retiredSample = await retireShows('e.source IS NULL', []);
  const retiredOld = await retireShows(`e.source = 'tmdb' AND NOT (e.external_id = ANY($1::text[]))`, [tmdbIds]);

  // every Astrix cinema screen, with the seat tiers it has
  const { rows: screens } = await pool.query<{ id: string; label: string; tiers: string[] }>(
    `SELECT sc.id, v.name || ', ' || sc.name AS label, array_agg(DISTINCT s.seat_type) AS tiers
       FROM screens sc JOIN venues v ON v.id = sc.venue_id JOIN seats s ON s.screen_id = sc.id
      WHERE v.name LIKE 'Astrix Cinemas%'
      GROUP BY sc.id, v.name, sc.name ORDER BY v.name, sc.name`,
  );
  if (!screens.length) throw new Error('No Astrix cinema screens: run npm run db:seed and npm run db:seed:catalog first.');

  // the two most popular films play on every screen; the rest are dealt across screens
  const [top1, top2, ...rest] = films;
  for (const [k, sc] of screens.entries()) {
    const own = rest.filter((_, i) => i % screens.length === k);
    const rotation = [top1!, ...(top2 ? [top2] : []), ...own];
    const prices = Object.fromEntries(sc.tiers.map((t) => [t, TIER_PRICE[t] ?? 25000]));
    await programme(sc.id, rotation, prices);
    console.log(`  ${sc.label}: ${rotation.map((f) => f.title).join(' / ')}`);
  }

  console.log(`films upserted: ${films.length}, shows created: ${created}, sample shows retired: ${retiredSample}, old shows retired: ${retiredOld}`);
}

main()
  .then(async () => {
    await pool.end();
    redis.disconnect();
  })
  .catch(async (err) => {
    console.error(err instanceof Error ? err.message : err);
    await pool.end().catch(() => {});
    redis.disconnect();
    process.exit(1);
  });
