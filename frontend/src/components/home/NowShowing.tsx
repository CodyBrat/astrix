import Link from 'next/link';
import { getCityEvents, getShows, type EventSummary } from '@/lib/api';
import { KIND_LABEL, dayLabel, duration, localDate, rupees, timeOf } from '@/lib/format';
import { serverNow } from '@/lib/now';
import { nowShowing, site } from '@/data/site';

interface Row {
  event: EventSummary;
  minPricePaise: number | null;
  seatsLeft: number;
}

/** One row per event: its next show, the lowest price that day, and real seats left that day. */
async function loadRows(): Promise<Row[]> {
  const events = await getCityEvents(site.city.slug);
  return Promise.all(
    events.map(async (event) => {
      const venues = await getShows(event.id, site.city.slug, localDate(new Date(event.next_show_at)));
      const shows = venues.flatMap((v) => v.shows);
      return {
        event,
        minPricePaise: shows.length ? Math.min(...shows.map((s) => s.minPricePaise)) : null,
        seatsLeft: shows.reduce((n, s) => n + s.seatsAvailable, 0),
      };
    }),
  );
}

function Arrow() {
  return (
    <svg className="arrow" viewBox="0 0 20 12" aria-hidden="true" focusable="false">
      <path d="M1 6h17M13 1.5 18 6l-5 4.5" />
    </svg>
  );
}

export async function NowShowing() {
  const [rows, now] = await Promise.all([loadRows(), serverNow()]);
  return (
    <section id="now" className="now" aria-labelledby="now-title" tabIndex={-1}>
      <header className="now__head grid">
        <p className="label">{nowShowing.label}</p>
        <h2 id="now-title" className="now__title" data-split="lines">
          {nowShowing.title}
        </h2>
              </header>

      {rows.length === 0 ? (
        <p className="now__empty">{nowShowing.empty}</p>
      ) : (
        <ol className="now__list">
          {rows.map(({ event, minPricePaise, seatsLeft }) => (
            <li key={event.id} className="now__row" data-reveal="clip">
              <Link className="now__link" href={`/events/${event.id}`}>
                <span className="now__fill" aria-hidden="true" />
                <span className="now__name">{event.title}</span>
                <span className="now__kind">
                  {KIND_LABEL[event.kind] ?? 'Event'}
                  {event.language ? `, ${event.language}` : ''}
                  <span className="now__sub">{duration(event.duration_min)}{event.certificate ? `, ${event.certificate}` : ''}</span>
                </span>
                <span className="now__when">
                  <span className="now__day">{dayLabel(event.next_show_at, now)}</span>
                  <span className="now__time">{timeOf(event.next_show_at)}</span>
                </span>
                <span className="now__price">
                  {minPricePaise !== null ? <>from {rupees(minPricePaise)}</> : null}
                  <span className="now__sub">{seatsLeft.toLocaleString('en-IN')} seats left that day</span>
                </span>
                <span className="now__go">
                  {nowShowing.book}
                  <Arrow />
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
