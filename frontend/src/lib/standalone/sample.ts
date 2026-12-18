/**
 * The sample catalogue the site uses while no backend is hosted: cities, Astrix cinemas, live venues
 * and live events. It mirrors backend/src/scripts/seed-catalog.ts so the two sources look the same.
 * Showtimes are generated from it in ./index.ts, relative to today.
 */
import type { City, EventKind } from '../api';

export const CITIES: City[] = [
  { id: 'city-mumbai', name: 'Mumbai', slug: 'mumbai', timezone: 'Asia/Kolkata' },
  { id: 'city-bengaluru', name: 'Bengaluru', slug: 'bengaluru', timezone: 'Asia/Kolkata' },
];

export interface Screen {
  id: string;
  city: string;
  venueId: string;
  venue: string;
  address: string;
  name: string;
  /** Price per seat tier in paise, and how many seats of each tier the room has. */
  tiers: Record<string, { price: number; seats: number }>;
}

const big = (price: Record<string, number>) => ({
  standard: { price: price.standard!, seats: 64 },
  premium: { price: price.premium!, seats: 64 },
  recliner: { price: price.recliner!, seats: 20 },
});
const mid = (price: Record<string, number>) => ({
  standard: { price: price.standard!, seats: 84 },
  premium: { price: price.premium!, seats: 28 },
});
const FILM_PRICE = { standard: 24000, premium: 34000, recliner: 65000 };

/** Cinema screens that films are programmed on, in the order films are dealt across them. */
export const CINEMA_SCREENS: Screen[] = [
  { id: 'scr-an1', city: 'mumbai', venueId: 'ven-andheri', venue: 'Astrix Cinemas, Andheri', address: 'Link Road, Andheri West', name: 'Audi 1', tiers: big(FILM_PRICE) },
  { id: 'scr-an2', city: 'mumbai', venueId: 'ven-andheri', venue: 'Astrix Cinemas, Andheri', address: 'Link Road, Andheri West', name: 'Audi 2', tiers: mid(FILM_PRICE) },
  { id: 'scr-in1', city: 'bengaluru', venueId: 'ven-indiranagar', venue: 'Astrix Cinemas, Indiranagar', address: '100 Feet Road', name: 'Audi 1', tiers: big(FILM_PRICE) },
  { id: 'scr-lp1', city: 'mumbai', venueId: 'ven-lowerparel', venue: 'Astrix Cinemas, Lower Parel', address: 'Senapati Bapat Marg', name: 'Audi 1', tiers: big(FILM_PRICE) },
  { id: 'scr-lp2', city: 'mumbai', venueId: 'ven-lowerparel', venue: 'Astrix Cinemas, Lower Parel', address: 'Senapati Bapat Marg', name: 'Audi 2', tiers: mid(FILM_PRICE) },
  { id: 'scr-lp3', city: 'mumbai', venueId: 'ven-lowerparel', venue: 'Astrix Cinemas, Lower Parel', address: 'Senapati Bapat Marg', name: 'Audi 3', tiers: mid(FILM_PRICE) },
];

const LIVE_ROOMS: Record<string, Omit<Screen, 'tiers'> & { seats: Record<string, number> }> = {
  'Harbour Arena': { id: 'scr-arena', city: 'mumbai', venueId: 'ven-arena', venue: 'Harbour Arena', address: 'Worli Sea Face', name: 'Arena', seats: { vip: 120, gold: 400, silver: 900 } },
  'The Loft, Bandra': { id: 'scr-loft', city: 'mumbai', venueId: 'ven-loft', venue: 'The Loft, Bandra', address: 'Hill Road, Bandra West', name: 'Main Room', seats: { front: 24, standard: 70 } },
  'Juhu Playhouse': { id: 'scr-playhouse', city: 'mumbai', venueId: 'ven-playhouse', venue: 'Juhu Playhouse', address: 'Juhu Church Road', name: 'Main Stage', seats: { stalls: 160, balcony: 88 } },
  'Bayview Stadium': { id: 'scr-stadium', city: 'mumbai', venueId: 'ven-stadium', venue: 'Bayview Stadium', address: 'Marine Lines', name: 'Main Bowl', seats: { pavilion: 120, east: 240, west: 240 } },
};

export interface LiveEvent {
  id: string;
  kind: Exclude<EventKind, 'movie' | 'other'>;
  title: string;
  description: string;
  durationMin: number;
  language: string;
  genres: string[];
  venue: keyof typeof LIVE_ROOMS;
  /** [days from today, hour, minute] in IST. */
  dates: [number, number, number][];
  prices: Record<string, number>;
}

export const LIVE: LiveEvent[] = [
  { id: 'live-raga-underground', kind: 'concert', title: 'Raga Underground', durationMin: 150, language: 'Instrumental', genres: ['Indie', 'Fusion'], description: 'Sitar, modular synths and a drummer who refuses to keep still.', venue: 'Harbour Arena', dates: [[3, 20, 0], [4, 20, 0]], prices: { vip: 450000, gold: 220000, silver: 99900 } },
  { id: 'live-bombay-brass-night', kind: 'concert', title: 'Bombay Brass Night', durationMin: 120, language: 'Instrumental', genres: ['Jazz'], description: 'A twelve-piece brass band plays the city back to itself.', venue: 'Harbour Arena', dates: [[6, 19, 30]], prices: { vip: 300000, gold: 150000, silver: 79900 } },
  { id: 'live-tiffin-talk', kind: 'comedy', title: 'Tiffin Talk', durationMin: 90, language: 'Hindi, English', genres: ['Stand-up'], description: 'An hour of stand-up about family WhatsApp groups and the people who run them.', venue: 'The Loft, Bandra', dates: [[0, 21, 0], [1, 21, 0], [2, 21, 0], [5, 20, 0]], prices: { standard: 59900, front: 89900 } },
  { id: 'live-overthinkers-anonymous', kind: 'comedy', title: 'Overthinkers Anonymous', durationMin: 75, language: 'English', genres: ['Stand-up'], description: 'Three comics, one microphone, no conclusions.', venue: 'The Loft, Bandra', dates: [[3, 22, 45], [4, 22, 45]], prices: { standard: 49900, front: 69900 } },
  { id: 'live-the-chawl-wedding', kind: 'play', title: 'The Chawl Wedding', durationMin: 110, language: 'Hindi', genres: ['Comedy', 'Theatre'], description: 'Forty neighbours, one courtyard and a wedding nobody agreed to host.', venue: 'Juhu Playhouse', dates: [[1, 19, 30], [2, 19, 30], [6, 16, 0]], prices: { stalls: 79900, balcony: 49900 } },
  { id: 'live-salt-and-sea', kind: 'play', title: 'Salt and Sea', durationMin: 95, language: 'English', genres: ['Drama', 'Theatre'], description: 'Two sisters argue over their late father\u2019s fishing boat for one long night.', venue: 'Juhu Playhouse', dates: [[4, 19, 30], [5, 19, 30]], prices: { stalls: 69900, balcony: 39900 } },
  { id: 'live-mumbai-tide-vs-goa-surf', kind: 'sport', title: 'Mumbai Tide FC vs Goa Surf FC', durationMin: 120, language: 'Football', genres: ['Football', 'League'], description: 'The coastal derby, under lights, with both sides level on points.', venue: 'Bayview Stadium', dates: [[5, 19, 0]], prices: { pavilion: 250000, east: 89900, west: 89900 } },
  { id: 'live-mariners-vs-peshwas', kind: 'sport', title: 'Mariners vs Peshwas', durationMin: 90, language: 'Kabaddi', genres: ['Kabaddi', 'League'], description: 'Mumbai Mariners host Pune Peshwas in the last league night of the season.', venue: 'Bayview Stadium', dates: [[2, 20, 0]], prices: { pavilion: 150000, east: 49900, west: 49900 } },
];

/** The room a live event plays in, with its prices attached to the room's seat counts. */
export function liveScreen(e: LiveEvent): Screen {
  const room = LIVE_ROOMS[e.venue]!;
  const { seats, ...rest } = room;
  return { ...rest, tiers: Object.fromEntries(Object.entries(seats).map(([t, n]) => [t, { price: e.prices[t] ?? 0, seats: n }])) };
}
