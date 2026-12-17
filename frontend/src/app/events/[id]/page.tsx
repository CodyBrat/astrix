import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getCityEvents, getEvent, getShows, type VenueShows } from '@/lib/api';
import { KIND_LABEL, duration, localDate, longDay, rupees, timeOf } from '@/lib/format';
import { serverNow } from '@/lib/now';
import { site } from '@/data/site';

const DAYS = 3;
const NONE = '00000000-0000-0000-0000-000000000000';

export async function generateStaticParams() {
  const events = await getCityEvents(site.city.slug);
  // Cache Components needs at least one sample; with the API down, a nil id renders the 404.
  return events.length ? events.map((e) => ({ id: e.id })) : [{ id: NONE }];
}

export async function generateMetadata({ params }: PageProps<'/events/[id]'>): Promise<Metadata> {
  const { id } = await params;
  const event = await getEvent(id);
  if (!event) return { title: 'Not found' };
  const kind = (KIND_LABEL[event.kind] ?? 'Event').toLowerCase();
  return {
    title: `${event.title}: showtimes in ${site.city.name}`,
    description: `${event.title}, a ${kind}${event.language ? ` in ${event.language}` : ''}. Live showtimes, prices and seats left in ${site.city.name} for the next ${DAYS} days.`,
  };
}

const AVAIL: Record<string, string> = { available: 'Seats free', filling_fast: 'Filling fast', sold_out: 'Sold out' };

export default async function EventPage({ params }: PageProps<'/events/[id]'>) {
  const { id } = await params;
  const event = await getEvent(id);
  if (!event) notFound();

  const today = await serverNow();
  const todayKey = localDate(today);
  const days = await Promise.all(
    Array.from({ length: DAYS }, async (_, i) => {
      const date = localDate(new Date(today.getTime() + i * 86_400_000));
      return { date, venues: await getShows(event.id, site.city.slug, date) };
    }),
  );
  const withShows = days.filter((d) => d.venues.length > 0);

  const meta = [
    event.language && { k: 'Language', v: event.language },
    event.certificate && { k: 'Certificate', v: event.certificate },
    { k: 'Running time', v: duration(event.duration_min) },
    event.genres.length > 0 && { k: 'Genre', v: event.genres.join(', ') },
  ].filter(Boolean) as { k: string; v: string }[];

  return (
    <article className="event">
      <header className="event__head">
        <p className="label" data-reveal="fade" data-intro>{KIND_LABEL[event.kind] ?? 'Event'} in {site.city.name}</p>
        <h1 className="event__title" data-split="lines" data-intro>{event.title}</h1>
        <dl className="event__meta" data-reveal="fade" data-intro data-delay="0.25">
          {meta.map((m) => (
            <div key={m.k}>
              <dt>{m.k}</dt>
              <dd>{m.v}</dd>
            </div>
          ))}
        </dl>
        {event.description && (
          <p className="event__desc" data-reveal="fade" data-intro data-delay="0.35">{event.description}</p>
        )}
      </header>

      <section className="showtimes" aria-labelledby="showtimes-title">
        <div className="showtimes__head">
          <h2 id="showtimes-title" className="showtimes__title">Showtimes</h2>
          <p className="showtimes__note">Live times and seats left. Seat maps open on this page in the next release.</p>
        </div>

        {withShows.length === 0 ? (
          <p className="showtimes__empty">No shows in {site.city.name} over the next {DAYS} days.</p>
        ) : (
          withShows.map((d) => <Day key={d.date} date={d.date} isToday={d.date === todayKey} venues={d.venues} />)
        )}
      </section>

      <p className="event__back">
        <Link className="link" href="/#now">Everything on in {site.city.name}</Link>
      </p>
    </article>
  );
}

function Day({ date, isToday, venues }: { date: string; isToday: boolean; venues: VenueShows[] }) {
  return (
    <section className="day" aria-label={longDay(date)} data-reveal="clip">
      <h3 className="day__title">
        {isToday ? 'Today, ' : ''}
        {longDay(date)}
      </h3>
      <ul className="day__venues">
        {venues.map((v) => (
          <li key={v.venueId} className="venue">
            <div className="venue__info">
              <p className="venue__name">{v.name}</p>
              {v.address && <p className="venue__addr">{v.address}</p>}
            </div>
            <ul className="venue__times">
              {v.shows.map((s) => (
                <li key={s.showId} className="slot" data-availability={s.availability}>
                  <span className="slot__time">{timeOf(s.startsAt)}</span>
                  <span className="slot__meta">
                    {s.screen}, from {rupees(s.minPricePaise)}
                  </span>
                  <span className="slot__left">
                    {s.availability === 'sold_out' ? AVAIL.sold_out : `${s.seatsAvailable} left`}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
