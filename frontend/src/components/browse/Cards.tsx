import Link from 'next/link';
import type { EventSummary } from '@/lib/api';
import { categoryByKind, eventPath } from '@/lib/catalog';
import { dayLabel, rupees, score, timeOf } from '@/lib/format';
import { Poster } from './Poster';

function Arrow() {
  return (
    <svg className="arrow" viewBox="0 0 20 12" aria-hidden="true" focusable="false">
      <path d="M1 6h17M13 1.5 18 6l-5 4.5" />
    </svg>
  );
}

/** The ticket stub under every card: the price on the left, the action on the right. On hover the
 *  ink floods it from the left, the same wipe the index rows used. */
function Stub({ price }: { price: number | null }) {
  return (
    <span className="card__stub">
      <span className="card__fill" aria-hidden="true" />
      <span className="card__price">{price != null ? <>from {rupees(price)}</> : 'See shows'}</span>
      <span className="card__go">
        Book
        <Arrow />
      </span>
    </span>
  );
}

/** Portrait card for films: a paper ticket holding the poster, the title, its genres and a stub. */
export function MovieCard({ event, priority = false }: { event: EventSummary; priority?: boolean }) {
  const rated = score(event.rating, event.vote_count);
  return (
    <Link className="card card--movie" href={eventPath(event.id)}>
      <span className="card__art">
        <Poster title={event.title} label={event.language ?? 'Film'} badge={event.certificate} priority={priority} src={event.poster_url} />
        {rated && (
          <span className="card__score">
            <span aria-hidden="true">★</span> {rated.value}/10 <span className="card__votes">{rated.votes}</span>
          </span>
        )}
      </span>
      <span className="card__body">
        <span className="card__title">{event.title}</span>
        <span className="card__meta">{[event.language, ...event.genres].filter(Boolean).join(' / ')}</span>
      </span>
      <Stub price={event.min_price_paise} />
    </Link>
  );
}

/** Landscape card for live events: when, what, where, and the lowest price on the stub. */
export function LiveCard({ event, now }: { event: EventSummary; now: Date }) {
  const cat = categoryByKind(event.kind);
  return (
    <Link className="card card--live" href={eventPath(event.id)}>
      <span className="card__art">
        <Poster title={event.title} label={cat?.one ?? 'Live'} sub={event.genres[0]} landscape src={event.backdrop_url} />
        <span className="card__date">
          {dayLabel(event.next_show_at, now)}, {timeOf(event.next_show_at)}
        </span>
      </span>
      <span className="card__body">
        <span className="card__title">{event.title}</span>
        <span className="card__meta">{event.next_venue}</span>
      </span>
      <Stub price={event.min_price_paise} />
    </Link>
  );
}
