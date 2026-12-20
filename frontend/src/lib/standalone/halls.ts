/**
 * Seating plans for the standalone sample halls, mirroring backend/src/scripts/seed*.ts and
 * seat-plans.ts so a hall looks the same with or without the backend. Expanded into seats exactly as
 * the backend's createScreen does: an aisle after a seat number leaves one empty grid cell.
 */
import type { SeatMap } from '../seatmap';

interface Row {
  label: string;
  count: number;
  type: string;
  section?: string;
  aisleAfter?: number[];
  offset?: number;
  accessible?: number[];
  companion?: number[];
}
export interface Hall {
  position: 'top' | 'bottom';
  notes: string | null;
  categories: { code: string; name: string; maxPerBooking?: number }[];
  rows: Row[];
}

const rows = (labels: string, count: number, type: string, extra: Partial<Row> = {}): Row[] =>
  [...labels].map((label) => ({ label, count, type, ...extra }));

const CINEMA = [
  { code: 'recliner', name: 'Recliner Rows', maxPerBooking: 4 },
  { code: 'premium', name: 'Prime Rows' },
  { code: 'standard', name: 'Classic Rows' },
];
const WHEELCHAIR = { accessible: [1, 2], companion: [3] };
const CINEMA_NOTE = 'Wheelchair spaces are at the left end of row A, with a companion seat beside them.';

const bigRoom: Hall = {
  position: 'top', notes: CINEMA_NOTE, categories: CINEMA,
  rows: [
    { label: 'A', count: 16, type: 'standard', aisleAfter: [4, 12], ...WHEELCHAIR },
    ...rows('BCD', 16, 'standard', { aisleAfter: [4, 12] }),
    ...rows('EFGH', 16, 'premium', { aisleAfter: [4, 12] }),
    ...rows('JK', 10, 'recliner', { offset: 3, aisleAfter: [5] }),
  ],
};
const midRoom: Hall = {
  position: 'top', notes: CINEMA_NOTE, categories: CINEMA,
  rows: [
    { label: 'A', count: 14, type: 'standard', aisleAfter: [7], ...WHEELCHAIR },
    ...rows('BCDEF', 14, 'standard', { aisleAfter: [7] }),
    ...rows('GH', 14, 'premium', { aisleAfter: [7] }),
  ],
};

export const HALLS: Record<string, Hall> = {
  'scr-an1': bigRoom,
  'scr-an2': midRoom,
  'scr-in1': bigRoom,
  'scr-lp1': bigRoom,
  'scr-lp2': midRoom,
  'scr-lp3': midRoom,
  'scr-arena': {
    position: 'top', notes: null,
    categories: [{ code: 'vip', name: 'VIP Floor', maxPerBooking: 4 }, { code: 'gold', name: 'Gold, Lower Tier' }, { code: 'silver', name: 'Silver, Upper Tier' }],
    rows: [
      ...rows('ABC', 30, 'vip', { section: 'FLOOR', aisleAfter: [15] }),
      ...rows('DEFGHJ', 40, 'gold', { section: 'LOWER', aisleAfter: [10, 30] }),
      ...rows('KLMNPQ', 40, 'silver', { section: 'UPPER', aisleAfter: [10, 30] }),
    ],
  },
  'scr-loft': {
    position: 'top', notes: null,
    categories: [{ code: 'front', name: 'Front Rows', maxPerBooking: 4 }, { code: 'standard', name: 'General' }],
    rows: [...rows('AB', 12, 'front'), ...rows('CDEFG', 14, 'standard')],
  },
  'scr-playhouse': {
    position: 'top', notes: null,
    categories: [{ code: 'stalls', name: 'Stalls' }, { code: 'balcony', name: 'Balcony' }],
    rows: [...rows('ABCDEFGH', 20, 'stalls', { aisleAfter: [10] }), ...rows('JKLM', 22, 'balcony', { section: 'BALCONY', aisleAfter: [11] })],
  },
  'scr-stadium': {
    position: 'top', notes: null,
    categories: [{ code: 'pavilion', name: 'Pavilion', maxPerBooking: 6 }, { code: 'east', name: 'East Stand' }, { code: 'west', name: 'West Stand' }],
    rows: [
      ...rows('ABCD', 30, 'pavilion', { section: 'PAVILION', aisleAfter: [15] }),
      ...rows('EFGHJK', 40, 'east', { section: 'EAST', aisleAfter: [10, 30] }),
      ...rows('LMNPQR', 40, 'west', { section: 'WEST', aisleAfter: [10, 30] }),
    ],
  },
};

/** A hall's seats on the grid, all available, priced from `prices` (paise per category). */
export function hallSeats(hall: Hall, prices: Record<string, number>): SeatMap['seats'] {
  const out: SeatMap['seats'] = [];
  hall.rows.forEach((r, y) => {
    const aisles = new Set(r.aisleAfter ?? []);
    let x = r.offset ?? 0;
    for (let n = 1; n <= r.count; n++) {
      out.push({
        id: out.length + 1, section: r.section ?? 'MAIN', row: r.label, number: n, type: r.type, x, y,
        pricePaise: prices[r.type] ?? 0, status: 'available',
        accessible: r.accessible?.includes(n) ?? false, companion: r.companion?.includes(n) ?? false, groupKey: null,
      });
      x += aisles.has(n) ? 2 : 1;
    }
  });
  return out;
}

/** Seats per category in a hall: the standalone showtimes count availability from these. */
export function hallCapacity(hall: Hall): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of hall.rows) out[r.type] = (out[r.type] ?? 0) + r.count;
  return out;
}
