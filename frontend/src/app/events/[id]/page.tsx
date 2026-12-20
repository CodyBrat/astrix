import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCities, getCityEvents, getEvent, getShows } from '@/lib/api';
import { DEFAULT_CITY, categoryByKind } from '@/lib/catalog';
import { duration, localDate, score } from '@/lib/format';
import { serverNow } from '@/lib/now';
import { Poster } from '@/components/browse/Poster';
import { Showtimes, type ShowDay } from '@/components/browse/Showtimes';
import { EventActions } from '@/components/event/EventActions';
import { GoodToKnow } from '@/components/event/GoodToKnow';
import { GlassBadge } from '@/components/liquid-glass';
import { site } from '@/data/site';

const DAYS = 7;
const NONE = '00000000-0000-0000-0000-000000000000';

export async function generateStaticParams() {
  const cities = await getCities();
  const ids = new Set((await Promise.all(cities.map((c) => getCityEvents(c.slug)))).flat().map((e) => e.id));
  return ids.size ? [...ids].map((id) => ({ id })) : [{ id: NONE }];
}

export async function generateMetadata({ params }: PageProps<'/events/[id]'>): Promise<Metadata> {
  const { id } = await params;
  const event = await getEvent(id);
  if (!event) return { title: 'Not found' };
  const one = (categoryByKind(event.kind)?.one ?? 'Event').toLowerCase();
  return {
    title: `${event.title}: book tickets`,
    description: `${event.title}, a ${one}${event.language ? ` in ${event.language}` : ''}. Showtimes, venues and prices for the next ${DAYS} days, with the booking fee shown up front.`,
  };
}

export default async function EventPage({ params }: PageProps<'/events/[id]'>) {
  const { id } = await params;
  const event = await getEvent(id);
  if (!event) notFound();

  const [cities, now] = await Promise.all([getCities(), serverNow()]);
  const dates = Array.from({ length: DAYS }, (_, i) => localDate(new Date(now.getTime() + i * 86_400_000)));
  const days: ShowDay[] = await Promise.all(
    dates.map(async (date) => {
      const perCity = await Promise.all(cities.map(async (c) => ({ city: c, venues: await getShows(event.id, c.slug, date) })));
      return {
        date,
        venues: perCity
          .sort((a, b) => Number(b.city.slug === DEFAULT_CITY) - Number(a.city.slug === DEFAULT_CITY))
          .flatMap(({ city, venues }) => venues.map((v) => ({ ...v, city: city.name }))),
      };
    }),
  );
  const cat = categoryByKind(event.kind);
  const chips = [event.language, event.certificate].filter(Boolean) as string[];
  const rated = score(event.rating, event.vote_count);

  return (
    <article className="event">
      <header className="event__banner">
        <div className="event__backdrop" aria-hidden="true">
          <Poster title={event.title} label={event.language ?? 'Film'} landscape src={event.backdrop_url} sizes="100vw" />
        </div>
        <div className="event__hero">
          <div className="event__poster">
            <Poster title={event.title} label={event.language ?? cat?.one ?? 'Event'} badge={event.certificate} priority src={event.poster_url} sizes="(max-width: 767px) 40vw, 260px" />
          </div>
          <div className="event__info">
            <div className="event__kicker">
              <p className="label" data-reveal="fade" data-intro>{cat?.one ?? 'Event'}</p>
              <GlassBadge className="w-[190px] bg-[#c9de7e] text-[#23261f]" dotColor="#4f6a2a" speed={0.25}>
                {event.kind === 'movie' ? 'Now showing' : 'On sale'}
              </GlassBadge>
            </div>
            <h1 className="event__title" data-split="lines" data-intro>{event.title}</h1>
            {chips.length > 0 && (
              <ul className="event__chips" aria-label="Language and certificate">
                {chips.map((c) => <li key={c} className="event__chip">{c}</li>)}
              </ul>
            )}
            <p className="event__facts">
              {duration(event.duration_min)}
              {event.genres.length > 0 && <> &nbsp;/&nbsp; {event.genres.join(', ')}</>}
            </p>
            {rated && (
              <p className="event__score">
                <span aria-hidden="true">★</span> {rated.value}/10 <span>{rated.votes} on TMDB</span>
              </p>
            )}
            <EventActions title={event.title} trailerUrl={event.trailer_url} />
          </div>
        </div>
      </header>

      {event.description && (
        <section className="event__about" aria-labelledby="about-title">
          <h2 id="about-title" className="rail__title">About</h2>
          <p>{event.description}</p>
        </section>
      )}

      <Showtimes days={days} today={dates[0]!} />

      <GoodToKnow holdMinutes={site.holdMinutes} feeRupees={site.feePaise / 100} />
    </article>
  );
}
