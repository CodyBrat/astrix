'use client';
import { useMemo, useState } from 'react';
import type { EventSummary } from '@/lib/api';
import { LiveCard, MovieCard } from './Cards';

/** Language and genre chips over a grid, the way the big apps filter a category. */
export function ExploreGrid({ events, portrait, now, empty }: { events: EventSummary[]; portrait: boolean; now: string; empty: string }) {
  const languages = useMemo(() => [...new Set(events.map((e) => e.language).filter(Boolean) as string[])].sort(), [events]);
  const genres = useMemo(() => [...new Set(events.flatMap((e) => e.genres))].sort(), [events]);
  const [lang, setLang] = useState<string | null>(null);
  const [genre, setGenre] = useState<string | null>(null);
  const shown = events.filter((e) => (!lang || e.language === lang) && (!genre || e.genres.includes(genre)));
  const nowDate = new Date(now);

  const chips = (label: string, items: string[], value: string | null, set: (v: string | null) => void) =>
    items.length > 1 && (
      <div className="chips" role="group" aria-label={label}>
        <span className="chips__label">{label}</span>
        {items.map((it) => (
          <button key={it} type="button" className="chip" aria-pressed={value === it} onClick={() => set(value === it ? null : it)}>
            {it}
          </button>
        ))}
      </div>
    );

  return (
    <>
      <div className="explore__filters">
        {chips('Language', languages, lang, setLang)}
        {chips('Genre', genres, genre, setGenre)}
      </div>
      {shown.length === 0 ? (
        <p className="browse__empty">{events.length ? 'Nothing matches those filters.' : empty}</p>
      ) : (
        <ul className={`grid-cards ${portrait ? 'grid-cards--portrait' : 'grid-cards--live'}`}>
          {shown.map((e) => (
            <li key={e.id}>{portrait ? <MovieCard event={e} /> : <LiveCard event={e} now={nowDate} />}</li>
          ))}
        </ul>
      )}
    </>
  );
}
