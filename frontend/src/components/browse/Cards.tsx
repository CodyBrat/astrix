import Link from 'next/link';
import type { EventSummary } from '@/lib/api';
import { categoryByKind, eventPath } from '@/lib/catalog';
import { dayLabel, rupees, timeOf } from '@/lib/format';
import { Poster } from './Poster';

/** Portrait card for films: poster, title, the one line people scan (genres). */
export function MovieCard({ event, priority = false }: { event: EventSummary; priority?: boolean }) {
  return (
    <Link className="card card--movie" href={eventPath(event.id)}>
      <span className="card__art">
        <Poster title={event.title} label={event.language ?? 'Film'} badge={event.certificate} priority={priority} />
      </span>
      <span className="card__title">{event.title}</span>
      <span className="card__meta">{event.genres.join(' / ')}</span>
    </Link>
  );
}

/** Landscape card for live events: when, what, where, and the lowest price. */
export function LiveCard({ event, now }: { event: EventSummary; now: Date }) {
  const cat = categoryByKind(event.kind);
  return (
    <Link className="card card--live" href={eventPath(event.id)}>
      <span className="card__art">
        <Poster title={event.title} label={cat?.one ?? 'Live'} sub={event.genres[0]} landscape />
        <span className="card__date">
          {dayLabel(event.next_show_at, now)}, {timeOf(event.next_show_at)}
        </span>
      </span>
      <span className="card__title">{event.title}</span>
      <span className="card__meta">{event.next_venue}</span>
      {event.min_price_paise != null && <span className="card__price">{rupees(event.min_price_paise)} onwards</span>}
    </Link>
  );
}
