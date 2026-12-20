'use client';
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import type { VenueShows } from '@/lib/api';
import { rupees, timeOf } from '@/lib/format';

export interface ShowDay {
  date: string;
  venues: (VenueShows & { city: string })[];
}

const dayParts = (date: string) => {
  const d = new Date(`${date}T12:00:00+05:30`);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o }).format(d);
  return { wd: f({ weekday: 'short' }).toUpperCase(), day: f({ day: 'numeric' }), mon: f({ month: 'short' }).toUpperCase() };
};

const NARROW = '(max-width: 760px)';
const watchNarrow = (change: () => void) => {
  const q = matchMedia(NARROW);
  q.addEventListener('change', change);
  return () => q.removeEventListener('change', change);
};

/** Date strip + venue rows with time chips: the booking surface every ticketing app shares. */
export function Showtimes({ days, today }: { days: ShowDay[]; today: string }) {
  const firstWithShows = days.find((d) => d.venues.length)?.date ?? today;
  const [selected, setSelected] = useState(firstWithShows);
  const day = days.find((d) => d.date === selected)!;
  const prices = days.flatMap((d) => d.venues.flatMap((v) => v.shows.map((s) => s.minPricePaise)));
  const lowest = prices.length ? Math.min(...prices) : null;
  const narrow = useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches, () => false);
  // the dates that have shows, as glass tabs: the selection travels between them as a lens
  const options = days
    .filter((d) => d.venues.length)
    .map((d) => {
      const p = dayParts(d.date);
      const words = d.date === today ? 'Today' : `${p.wd[0]}${p.wd.slice(1).toLowerCase()}`;
      return { value: d.date, label: narrow ? `${words.slice(0, 3)} ${p.day}` : `${words} ${p.day} ${p.mon[0]}${p.mon.slice(1).toLowerCase()}`, 'aria-label': `${words}, ${p.day} ${p.mon}` };
    });

  return (
    <section id="showtimes" className="showtimes light" aria-labelledby="showtimes-title" tabIndex={-1}>
      <div className="showtimes__head">
        <h2 id="showtimes-title" className="rail__title">Showtimes</h2>
        <ul className="showtimes__legend" aria-label="Legend">
          <li data-availability="available">Seats free</li>
          <li data-availability="filling_fast">Filling fast</li>
          <li data-availability="sold_out">Sold out</li>
        </ul>
      </div>

      <div className="dates dates--glass">
        <GlassTabs aria-label="Choose a date" size={narrow ? 'sm' : 'md'} value={selected} onValueChange={setSelected} options={options} />
      </div>

      <div role="tabpanel" aria-label={selected}>
        {day.venues.length === 0 ? (
          <p className="browse__empty">No shows on this day.</p>
        ) : (
          <ul className="venues">
            {day.venues.map((v) => (
              <li key={v.venueId} className="venue">
                <div className="venue__info">
                  <p className="venue__name">{v.name}</p>
                  <p className="venue__addr">{[v.address, v.city].filter(Boolean).join(', ')}</p>
                </div>
                <ul className="venue__times">
                  {v.shows.map((s) => (
                    <li key={s.showId}>
                      {s.availability === 'sold_out' ? (
                        <span className="slot" data-availability="sold_out" aria-label={`${timeOf(s.startsAt)}, ${s.screen}, sold out`}>
                          <span className="slot__time">{timeOf(s.startsAt)}</span>
                          <span className="slot__meta">Sold out</span>
                        </span>
                      ) : (
                        <GlassButton asChild material="tinted" className="slot slot--glass" data-availability={s.availability}>
                          <Link
                            href={`/shows/${encodeURIComponent(s.showId)}`}
                            prefetch={false}
                            title={`${s.screen}, ${rupees(s.minPricePaise)} to ${rupees(s.maxPricePaise)}, ${s.seatsAvailable} seats left`}
                            aria-label={`Choose seats for ${timeOf(s.startsAt)}, ${s.screen}, from ${rupees(s.minPricePaise)}`}
                          >
                            <span className="slot__time">{timeOf(s.startsAt)}</span>
                            <span className="slot__meta">{s.screen}</span>
                          </Link>
                        </GlassButton>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        {lowest !== null && (
          <p className="showtimes__note">Tickets from {rupees(lowest)}, plus the ₹30 booking fee per seat. Pick a time to choose your seats.</p>
        )}
      </div>
    </section>
  );
}
