'use client';
import { useState } from 'react';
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

/** Date strip + venue rows with time chips: the booking surface every ticketing app shares. */
export function Showtimes({ days, today }: { days: ShowDay[]; today: string }) {
  const firstWithShows = days.find((d) => d.venues.length)?.date ?? today;
  const [selected, setSelected] = useState(firstWithShows);
  const day = days.find((d) => d.date === selected)!;
  const prices = days.flatMap((d) => d.venues.flatMap((v) => v.shows.map((s) => s.minPricePaise)));
  const lowest = prices.length ? Math.min(...prices) : null;

  return (
    <section id="showtimes" className="showtimes" aria-labelledby="showtimes-title" tabIndex={-1}>
      <div className="showtimes__head">
        <h2 id="showtimes-title" className="rail__title">Showtimes</h2>
        <ul className="showtimes__legend" aria-label="Legend">
          <li data-availability="available">Seats free</li>
          <li data-availability="filling_fast">Filling fast</li>
          <li data-availability="sold_out">Sold out</li>
        </ul>
      </div>

      <div className="dates" role="tablist" aria-label="Choose a date" data-lenis-prevent>
        {days.map((d) => {
          const p = dayParts(d.date);
          const none = d.venues.length === 0;
          return (
            <button
              key={d.date}
              type="button"
              role="tab"
              className="date"
              aria-selected={d.date === selected}
              disabled={none}
              onClick={() => setSelected(d.date)}
            >
              <span className="date__wd">{d.date === today ? 'TODAY' : p.wd}</span>
              <span className="date__day">{p.day}</span>
              <span className="date__mon">{p.mon}</span>
            </button>
          );
        })}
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
                    <li
                      key={s.showId}
                      className="slot"
                      data-availability={s.availability}
                      title={`${s.screen}, ${rupees(s.minPricePaise)} to ${rupees(s.maxPricePaise)}, ${s.seatsAvailable} seats left`}
                    >
                      <span className="slot__time">{timeOf(s.startsAt)}</span>
                      <span className="slot__meta">{s.screen}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        {lowest !== null && (
          <p className="showtimes__note">Tickets from {rupees(lowest)}, plus the ₹30 booking fee per seat. Seat selection opens here in the next release.</p>
        )}
      </div>
    </section>
  );
}
