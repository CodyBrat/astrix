import 'server-only';
import { cacheLife } from 'next/cache';
import type { EventDetail } from '../api';

/**
 * Films now playing in India, straight from TMDB, for when no Astrix backend is configured.
 * Server-only: TMDB_API_KEY is read on the Next.js server and never reaches the browser (it has no
 * NEXT_PUBLIC_ prefix). Mirrors backend/src/scripts/seed-tmdb.ts, which does the same import into
 * Postgres once the backend is hosted.
 *
 * "This product uses the TMDB API but is not endorsed or certified by TMDB." (credited in the footer)
 */

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const MAX_FILMS = 20;

export type Film = EventDetail & { popularity: number };

interface ListMovie { id: number; poster_path: string | null; popularity: number }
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
  release_dates?: { results: { iso_3166_1: string; release_dates: { certification: string }[] }[] };
  videos?: { results: { site: string; type: string; key: string; official: boolean }[] };
}

async function tmdb<T>(key: string, path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  // v4 read access tokens are JWTs and go in a header; v3 keys go in the query string
  const token = key.startsWith('eyJ');
  if (!token) url.searchParams.set('api_key', key);
  const res = await fetch(url, { headers: { accept: 'application/json', ...(token ? { authorization: `Bearer ${key}` } : {}) } });
  if (!res.ok) throw new Error(`TMDB ${path}: ${res.status}`);
  return (await res.json()) as T;
}

const languageName = new Intl.DisplayNames(['en'], { type: 'language' });

function toFilm(d: Detail, popularity: number): Film {
  const india = d.release_dates?.results.find((r) => r.iso_3166_1 === 'IN');
  const cert = india?.release_dates.map((r) => r.certification.trim()).find(Boolean);
  const vids = (d.videos?.results ?? []).filter((v) => v.site === 'YouTube' && v.type === 'Trailer');
  const trailer = vids.find((v) => v.official) ?? vids[0];
  return {
    id: `tmdb-${d.id}`,
    kind: 'movie',
    title: d.title,
    description: d.overview || null,
    duration_min: d.runtime && d.runtime > 0 ? d.runtime : 130,
    language: languageName.of(d.original_language) ?? d.original_language,
    certificate: cert ? cert.replace(/[\s/]+/g, '').toUpperCase() : null,
    genres: d.genres.map((g) => g.name),
    poster_url: d.poster_path ? `${IMG}/w500${d.poster_path}` : null,
    backdrop_url: d.backdrop_path ? `${IMG}/w1280${d.backdrop_path}` : null,
    release_date: d.release_date || null,
    rating: d.vote_count > 0 ? Math.round(d.vote_average * 10) / 10 : null,
    vote_count: d.vote_count,
    trailer_url: trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null,
    source: 'tmdb',
    popularity,
  };
}

/** The 20 most popular films now playing in India, most popular first. Empty without a key. */
export async function nowPlayingFilms(): Promise<Film[]> {
  'use cache';
  cacheLife('hours');
  const key = process.env.TMDB_API_KEY?.trim();
  if (!key) {
    console.warn('[astrix] TMDB_API_KEY is not set: no films are listed. Add it to frontend/.env.local.');
    return [];
  }
  try {
    const seen = new Map<number, ListMovie>();
    for (let page = 1; page <= 3; page++) {
      const r = await tmdb<{ results: ListMovie[]; total_pages: number }>(key, '/movie/now_playing', { region: 'IN', language: 'en-IN', page: String(page) });
      for (const m of r.results) if (m.poster_path && !seen.has(m.id)) seen.set(m.id, m);
      if (page >= r.total_pages) break;
    }
    const top = [...seen.values()].sort((a, b) => b.popularity - a.popularity).slice(0, MAX_FILMS);
    const details = await Promise.all(
      top.map((m) => tmdb<Detail>(key, `/movie/${m.id}`, { language: 'en-IN', append_to_response: 'release_dates,videos' })),
    );
    return details.map((d, i) => toFilm(d, top[i]!.popularity));
  } catch (err) {
    // TMDB down or the key rejected: list no films, and try again in minutes rather than hours
    cacheLife('minutes');
    console.error('[astrix] TMDB request failed:', (err as Error).message);
    return [];
  }
}
