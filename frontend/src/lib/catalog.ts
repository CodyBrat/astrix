import type { EventKind, EventSummary } from './api';

/** The browse categories shown in the header, mapped to backend event kinds. */
export const CATEGORIES = [
  { slug: 'movies', kind: 'movie', label: 'Movies', one: 'Film' },
  { slug: 'music', kind: 'concert', label: 'Music', one: 'Gig' },
  { slug: 'comedy', kind: 'comedy', label: 'Comedy', one: 'Stand-up' },
  { slug: 'theatre', kind: 'play', label: 'Theatre', one: 'Play' },
  { slug: 'sports', kind: 'sport', label: 'Sports', one: 'Match' },
] as const satisfies readonly { slug: string; kind: EventKind; label: string; one: string }[];

export type Category = (typeof CATEGORIES)[number];

export const categoryBySlug = (slug: string) => CATEGORIES.find((c) => c.slug === slug);
export const categoryByKind = (kind: string) => CATEGORIES.find((c) => c.kind === kind);

export const DEFAULT_CITY = 'mumbai';

/** Path for a city's pages; the default city lives at the root. */
export const cityPath = (city: string, rest = '') => (city === DEFAULT_CITY ? `/${rest}`.replace(/\/$/, '') || '/' : `/${city}${rest ? `/${rest}` : ''}`);

export const eventPath = (id: string) => `/events/${id}`;

/** The compact record the header search needs. */
export interface SearchItem {
  id: string;
  title: string;
  kind: string;
  meta: string;
  city: string;
}

export const toSearchItem = (e: EventSummary, city: string): SearchItem => ({
  id: e.id,
  title: e.title,
  kind: e.kind,
  meta: [categoryByKind(e.kind)?.one, e.language].filter(Boolean).join(', '),
  city,
});
