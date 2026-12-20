/** Display names, order (best first) and per-booking limits for the dev seed halls' seat categories. */
import type { SeatCategory } from '../modules/catalog/service.js';

export const CINEMA_CATEGORIES: SeatCategory[] = [
  { code: 'recliner', name: 'Recliner Rows', maxPerBooking: 4 },
  { code: 'premium', name: 'Prime Rows' },
  { code: 'standard', name: 'Classic Rows' },
];
export const ARENA_CATEGORIES: SeatCategory[] = [
  { code: 'vip', name: 'VIP Floor', maxPerBooking: 4 },
  { code: 'gold', name: 'Gold, Lower Tier' },
  { code: 'silver', name: 'Silver, Upper Tier' },
];
export const STADIUM_CATEGORIES: SeatCategory[] = [
  { code: 'pavilion', name: 'Pavilion', maxPerBooking: 6 },
  { code: 'east', name: 'East Stand' },
  { code: 'west', name: 'West Stand' },
];
export const PLAYHOUSE_CATEGORIES: SeatCategory[] = [
  { code: 'stalls', name: 'Stalls' },
  { code: 'balcony', name: 'Balcony' },
];
export const COMEDY_CATEGORIES: SeatCategory[] = [
  { code: 'front', name: 'Front Rows', maxPerBooking: 4 },
  { code: 'standard', name: 'General' },
];

/** Front-row wheelchair spaces, with a companion seat beside each pair, for a cinema's first row. */
export const WHEELCHAIR_FRONT = { accessible: [1, 2], companion: [3] };
export const CINEMA_NOTE = 'Wheelchair spaces are at the left end of row A, with a companion seat beside them.';
