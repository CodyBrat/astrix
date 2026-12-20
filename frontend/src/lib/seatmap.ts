/**
 * The seat map a show returns (backend GET /v1/shows/:id/seats, or the standalone simulation) and the
 * selection rules the seat screen applies before asking the backend to hold seats. The backend
 * enforces the same rules again (CATEGORY_LIMIT, INCOMPLETE_GROUP); these only make the screen honest.
 */

export type SeatStatus = 'available' | 'held' | 'booked' | 'blocked';
export type Availability = 'available' | 'filling_fast' | 'sold_out';

export interface Seat {
  id: number;
  section: string;
  row: string;
  number: number;
  /** The seat's category code. */
  type: string;
  x: number;
  y: number;
  pricePaise: number;
  status: SeatStatus;
  accessible: boolean;
  companion: boolean;
  groupKey: string | null;
}

export interface SeatCategory {
  code: string;
  name: string;
  maxPerBooking: number | null;
  minPricePaise: number;
  maxPricePaise: number;
  seatsTotal: number;
  seatsAvailable: number;
  availability: Availability;
}

export interface SeatMap {
  show: {
    id: string;
    startsAt: string;
    status: string;
    event: { id: string; title: string; kind: string };
    venue: { id: string; name: string };
    screen: { id: string; name: string; position: 'top' | 'bottom'; notes: string | null };
  };
  pricing: { currency: 'INR'; convenienceFeePaisePerSeat: number };
  holdTtlSeconds: number;
  maxSeatsPerBooking: number;
  grid: { columns: number; rows: number };
  rows: Array<{ label: string; section: string; y: number }>;
  sections: Array<{ name: string; fromY: number; toY: number }>;
  categories: SeatCategory[];
  seats: Seat[];
}

/** The most seats of a category one booking may take. */
export const categoryLimit = (map: SeatMap, c: SeatCategory) =>
  Math.min(map.maxSeatsPerBooking, c.maxPerBooking ?? map.maxSeatsPerBooking);

/** The seats that are booked as one unit with `seat` (itself alone when it is not grouped). */
export function unitOf(map: SeatMap, seat: Seat): Seat[] {
  if (!seat.groupKey) return [seat];
  return map.seats.filter((s) => s.groupKey === seat.groupKey).sort((a, b) => a.x - b.x);
}

export type PickResult = { selected: number[]; message?: string };

/**
 * What tapping `seat` does to the selection, BookMyShow style:
 * - with nothing (or a full set) selected, it picks `quantity` seats starting at the tapped one and
 *   running along the row, stopping at an aisle or a taken seat;
 * - with a partial set, it adds or removes one seat (or one whole couple or sofa);
 * - couple and sofa seats always move together, and never more seats than the quantity.
 */
export function pick(map: SeatMap, selected: number[], seat: Seat, quantity: number): PickResult {
  const free = (s: Seat) => s.status === 'available' && s.type === seat.type;
  const unit = unitOf(map, seat);
  const unitIds = unit.map((s) => s.id);
  const has = (id: number) => selected.includes(id);

  // tapping a selected seat releases it (and its group)
  if (has(seat.id)) return { selected: selected.filter((id) => !unitIds.includes(id)) };
  if (!unit.every(free)) return { selected, message: 'That seat is no longer available.' };
  if (unit.length > quantity) {
    return { selected, message: `This ${unit.length === 2 ? 'couple seat' : 'sofa'} seats ${unit.length}. Choose ${unit.length} or more tickets to book it.` };
  }

  // a partial selection grows one unit at a time
  if (selected.length > 0 && selected.length < quantity) {
    if (selected.length + unit.length > quantity) {
      return { selected, message: `You have ${quantity - selected.length} seat${quantity - selected.length === 1 ? '' : 's'} left to pick.` };
    }
    return { selected: [...selected, ...unitIds] };
  }

  // otherwise start fresh from the tapped seat and fill along the row
  const row = map.seats.filter((s) => s.y === seat.y && s.section === seat.section).sort((a, b) => a.x - b.x);
  const out: number[] = [...unitIds];
  const take = (s: Seat) => {
    const u = unitOf(map, s);
    if (!u.every(free) || out.length + u.length > quantity || u.some((x) => out.includes(x.id))) return false;
    out.push(...u.map((x) => x.id));
    return true;
  };
  const walk = (dir: 1 | -1) => {
    let edge = dir === 1 ? Math.max(...unit.map((s) => s.x)) : Math.min(...unit.map((s) => s.x));
    while (out.length < quantity) {
      const next = row.find((s) => s.x === edge + dir);
      if (!next || !take(next)) break; // an aisle (no seat in the next cell) or a taken seat stops the run
      edge = dir === 1 ? Math.max(...unitOf(map, next).map((s) => s.x)) : Math.min(...unitOf(map, next).map((s) => s.x));
    }
  };
  walk(1);
  walk(-1);
  return { selected: out };
}

/** Seats the backend no longer offers are dropped from a selection after a refresh. */
export function stillFree(map: SeatMap, selected: number[]): number[] {
  const byId = new Map(map.seats.map((s) => [s.id, s]));
  return selected.filter((id) => byId.get(id)?.status === 'available');
}

export const seatLabel = (s: Seat) => `${s.row}${s.number}`;
