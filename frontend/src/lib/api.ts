import 'server-only';
import { cacheLife } from 'next/cache';

import * as standalone from './standalone';

/**
 * Where the site's data comes from.
 * - ASTRIX_API_URL set: the Astrix backend (backend/ in this repo), the real source with bookings.
 * - ASTRIX_API_URL unset: standalone mode for hosting the site on its own. Films come straight from
 *   TMDB (TMDB_API_KEY, server-only) and cinemas, live events and showtimes from a sample catalogue.
 */
const API = process.env.ASTRIX_API_URL?.trim().replace(/\/$/, '') || null;

export type EventKind = 'movie' | 'concert' | 'play' | 'sport' | 'comedy' | 'other';

export interface City {
  id: string;
  name: string;
  slug: string;
  timezone: string;
}

export interface EventSummary {
  id: string;
  kind: EventKind;
  title: string;
  language: string | null;
  certificate: string | null;
  genres: string[];
  poster_url: string | null;
  backdrop_url: string | null;
  /** TMDB audience score out of 10, and how many votes it is based on. Null for our own events. */
  rating: string | number | null;
  vote_count: number | null;
  release_date: string | null;
  source: string | null;
  duration_min: number;
  next_show_at: string;
  show_count: number;
  venue_count: number;
  next_venue: string;
  min_price_paise: number | null;
}

export interface EventDetail extends Omit<EventSummary, 'next_show_at' | 'show_count' | 'venue_count' | 'next_venue' | 'min_price_paise'> {
  description: string | null;
  trailer_url: string | null;
}

export interface ShowSlot {
  showId: string;
  startsAt: string;
  screen: string;
  minPricePaise: number;
  maxPricePaise: number;
  seatsAvailable: number;
  availability: 'available' | 'filling_fast' | 'sold_out';
}

export interface VenueShows {
  venueId: string;
  name: string;
  address: string | null;
  shows: ShowSlot[];
}

async function get<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API}/v1${path}`, { headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    // Backend down: pages render their empty states instead of failing the build.
    return null;
  }
}

export async function getCities(): Promise<City[]> {
  'use cache';
  cacheLife('minutes');
  if (!API) return standalone.getCities();
  return (await get<City[]>('/cities')) ?? [];
}

export async function getCityEvents(citySlug: string): Promise<EventSummary[]> {
  'use cache';
  cacheLife('minutes');
  if (!API) return standalone.getCityEvents(citySlug);
  return (await get<EventSummary[]>(`/cities/${encodeURIComponent(citySlug)}/events`)) ?? [];
}

export async function getEvent(id: string): Promise<EventDetail | null> {
  'use cache';
  cacheLife('minutes');
  if (!API) return standalone.getEvent(id);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return get<EventDetail>(`/events/${id}`);
}

export async function getShows(eventId: string, citySlug: string, date: string): Promise<VenueShows[]> {
  'use cache';
  cacheLife('minutes');
  if (!API) return standalone.getShows(eventId, citySlug, date);
  return (await get<VenueShows[]>(`/events/${eventId}/shows?city=${encodeURIComponent(citySlug)}&date=${date}`)) ?? [];
}

