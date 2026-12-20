import 'server-only';
import type { City, EventDetail, EventSummary, ShowSlot, VenueShows } from '../api';
import { localDate } from '../format';
import type { SeatMap } from '../seatmap';
import { HALLS, hallSeats } from './halls';
import { CINEMA_SCREENS, CITIES, LIVE, liveScreen, type Screen } from './sample';
import { nowPlayingFilms, type Film } from './tmdb';

/**
 * The data source used while no Astrix backend is hosted (ASTRIX_API_URL unset): films from TMDB,
 * everything else from the sample catalogue, and a week of showtimes generated from today. It answers
 * the same four questions as the backend, in the same shapes, so no page knows the difference.
 * Seat counts are simulated: there is no booking here until the backend is back.
 */

const DAYS = 7;
const IST_MIN = 330;

interface Show { id: string; eventId: string; screen: Screen; startsAt: Date }

/** A Date for an IST wall-clock time, `day` days from today. */
function ist(day: number, minuteOfDay: number, now: Date): Date {
  const local = new Date(now.getTime() + IST_MIN * 60_000);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + day);
  return new Date(midnight + (minuteOfDay - IST_MIN) * 60_000);
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Fill a screen for a week with its films back to back, 09:30 to about 23:30, like the backend seed. */
function programme(screen: Screen, films: Film[], now: Date, out: Show[]) {
  for (let day = 0; day < DAYS; day++) {
    let minute = 9 * 60 + 30 + (day % 3) * 15;
    let i = day;
    while (minute < 23 * 60 + 15) {
      const film = films[i % films.length]!;
      const startsAt = ist(day, minute, now);
      if (startsAt > now) out.push({ id: `${screen.id}-${startsAt.getTime()}`, eventId: film.id, screen, startsAt });
      minute = Math.ceil((minute + film.duration_min + 25) / 15) * 15; // film, cleaning and ads, next quarter hour
      i++;
    }
  }
}

async function catalogue(now: Date) {
  const films = await nowPlayingFilms();
  const shows: Show[] = [];
  if (films.length) {
    // the two most popular films play on every screen; the rest are dealt across screens
    const [top1, top2, ...rest] = films;
    CINEMA_SCREENS.forEach((screen, k) => {
      const own = rest.filter((_, i) => i % CINEMA_SCREENS.length === k);
      programme(screen, [top1!, ...(top2 ? [top2] : []), ...own], now, shows);
    });
  }
  for (const e of LIVE) {
    const screen = liveScreen(e);
    for (const [day, hh, mm] of e.dates) {
      const startsAt = ist(day, hh * 60 + mm, now);
      if (startsAt > now) shows.push({ id: `${e.id}-${startsAt.getTime()}`, eventId: e.id, screen, startsAt });
    }
  }
  return { films, shows };
}

const liveDetail = (e: (typeof LIVE)[number]): EventDetail => ({
  id: e.id, kind: e.kind, title: e.title, description: e.description, duration_min: e.durationMin,
  language: e.language, certificate: null, genres: e.genres, poster_url: null, backdrop_url: null,
  rating: null, vote_count: null, release_date: null, source: null, trailer_url: null,
});

const prices = (s: Screen) => Object.values(s.tiers).map((t) => t.price);
const seats = (s: Screen) => Object.values(s.tiers).reduce((n, t) => n + t.seats, 0);

/** Simulated seats left: steady per show, fuller in the evening and the closer the show is. */
function seatsLeft(show: Show, now: Date) {
  const total = seats(show.screen);
  const r = (hash(show.id) % 1000) / 1000;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }).format(show.startsAt));
  const soon = Math.max(0, 1 - (show.startsAt.getTime() - now.getTime()) / (3 * 86_400_000));
  const sold = r > 0.97 ? 1 : Math.min(0.95, 0.1 + r * 0.5 + (hour >= 18 ? 0.2 : 0) + soon * 0.2);
  return Math.round(total * (1 - sold));
}

export async function getCities(): Promise<City[]> {
  return CITIES;
}

export async function getCityEvents(citySlug: string): Promise<EventSummary[]> {
  const now = new Date();
  const { films, shows } = await catalogue(now);
  const details: EventDetail[] = [...films, ...LIVE.map(liveDetail)];
  const out: EventSummary[] = [];
  for (const d of details) {
    const own = shows.filter((s) => s.eventId === d.id && s.screen.city === citySlug).sort((a, b) => +a.startsAt - +b.startsAt);
    if (!own.length) continue;
    const { description: _d, trailer_url: _t, ...rest } = d;
    out.push({
      ...rest,
      next_show_at: own[0]!.startsAt.toISOString(),
      show_count: own.length,
      venue_count: new Set(own.map((s) => s.screen.venueId)).size,
      next_venue: own[0]!.screen.venue,
      min_price_paise: Math.min(...own.flatMap((s) => prices(s.screen))),
    });
  }
  return out.sort((a, b) => a.next_show_at.localeCompare(b.next_show_at));
}

export async function getEvent(id: string): Promise<EventDetail | null> {
  const live = LIVE.find((e) => e.id === id);
  if (live) return liveDetail(live);
  const film = (await nowPlayingFilms()).find((f) => f.id === id);
  if (!film) return null;
  const { popularity: _p, ...detail } = film;
  return detail;
}

export async function getShows(eventId: string, citySlug: string, date: string): Promise<VenueShows[]> {
  const now = new Date();
  const { shows } = await catalogue(now);
  const day = shows
    .filter((s) => s.eventId === eventId && s.screen.city === citySlug && localDate(s.startsAt) === date)
    .sort((a, b) => a.screen.venue.localeCompare(b.screen.venue) || +a.startsAt - +b.startsAt);
  const venues = new Map<string, VenueShows>();
  for (const s of day) {
    let v = venues.get(s.screen.venueId);
    if (!v) venues.set(s.screen.venueId, (v = { venueId: s.screen.venueId, name: s.screen.venue, address: s.screen.address, shows: [] }));
    const left = seatsLeft(s, now);
    const total = seats(s.screen);
    const slot: ShowSlot = {
      showId: s.id,
      startsAt: s.startsAt.toISOString(),
      screen: s.screen.name,
      minPricePaise: Math.min(...prices(s.screen)),
      maxPricePaise: Math.max(...prices(s.screen)),
      seatsAvailable: left,
      availability: left === 0 ? 'sold_out' : left / total < 0.2 ? 'filling_fast' : 'available',
    };
    v.shows.push(slot);
  }
  return [...venues.values()];
}

/**
 * A simulated seat map for a standalone show: the hall's real plan, with taken seats spread so the
 * count matches the "seats left" the showtimes list shows. Steady per show, so a refresh agrees.
 */
export async function getSeatMap(showId: string): Promise<SeatMap | null> {
  const now = new Date();
  const { films, shows } = await catalogue(now);
  const show = shows.find((s) => s.id === showId);
  const hall = show && HALLS[show.screen.id];
  if (!show || !hall) return null;

  const event = films.find((f) => f.id === show.eventId) ?? LIVE.map(liveDetail).find((e) => e.id === show.eventId);
  if (!event) return null;
  const prices = Object.fromEntries(Object.entries(show.screen.tiers).map(([t, v]) => [t, v.price]));
  const seats = hallSeats(hall, prices);

  // take the seats people take first: the middle of the hall, then outwards, with some noise
  const taken = seats.length - seatsLeft(show, now);
  const cols = Math.max(...seats.map((s) => s.x)) + 1;
  const rowsN = Math.max(...seats.map((s) => s.y)) + 1;
  const desirability = (s: (typeof seats)[number]) => {
    const dx = Math.abs(s.x - (cols - 1) / 2) / cols;
    const dy = Math.abs(s.y - rowsN * 0.6) / rowsN;
    return dx + dy + ((hash(`${show.id}:${s.id}`) % 1000) / 1000) * 0.6;
  };
  for (const s of [...seats].sort((a, b) => desirability(a) - desirability(b)).slice(0, Math.max(0, taken))) s.status = 'booked';

  const categories: SeatMap['categories'] = hall.categories.flatMap((c) => {
    const own = seats.filter((s) => s.type === c.code);
    if (!own.length) return [];
    const available = own.filter((s) => s.status === 'available').length;
    return [{
      code: c.code, name: c.name, maxPerBooking: c.maxPerBooking ?? null,
      minPricePaise: prices[c.code] ?? 0, maxPricePaise: prices[c.code] ?? 0,
      seatsTotal: own.length, seatsAvailable: available,
      availability: available === 0 ? 'sold_out' : available / own.length < 0.2 ? 'filling_fast' : 'available',
    }];
  });

  const rows: SeatMap['rows'] = [];
  const sections: SeatMap['sections'] = [];
  for (const s of seats) {
    const r = rows[rows.length - 1];
    if (!r || r.y !== s.y) rows.push({ label: s.row, section: s.section, y: s.y });
    const sec = sections[sections.length - 1];
    if (sec?.name === s.section) sec.toY = s.y;
    else sections.push({ name: s.section, fromY: s.y, toY: s.y });
  }

  return {
    show: {
      id: show.id, startsAt: show.startsAt.toISOString(), status: 'on_sale',
      event: { id: event.id, title: event.title, kind: event.kind },
      venue: { id: show.screen.venueId, name: show.screen.venue },
      screen: { id: show.screen.id, name: show.screen.name, position: hall.position, notes: hall.notes },
    },
    pricing: { currency: 'INR', convenienceFeePaisePerSeat: 3000 },
    holdTtlSeconds: 480,
    maxSeatsPerBooking: 10,
    grid: { columns: cols, rows: rowsN },
    rows,
    sections,
    categories,
    seats,
  };
}
