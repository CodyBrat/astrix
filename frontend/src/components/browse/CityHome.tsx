import Link from 'next/link';
import { getCities, getCityEvents } from '@/lib/api';
import { CATEGORIES, cityPath } from '@/lib/catalog';
import { serverNow } from '@/lib/now';
import { TheatreHero } from '@/components/theatre/TheatreHero';
import { LiveCard, MovieCard } from './Cards';
import { Rail } from './Rail';
import { GlassCard } from '@/components/liquid-glass';

export async function CityHome({ city }: { city: string }) {
  const [events, cities, now] = await Promise.all([getCityEvents(city), getCities(), serverNow()]);
  const cityName = cities.find((c) => c.slug === city)?.name ?? city;
  // the releases most people have seen and rated lead, then the ones on the most screens
  const movies = events.filter((e) => e.kind === 'movie').sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0) || b.show_count - a.show_count);
  const live = events.filter((e) => e.kind !== 'movie');
  const nights = live.filter((e) => e.kind === 'comedy' || e.kind === 'play');
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.slug, events.filter((e) => e.kind === c.kind).length]));

  return (
    <>
      <TheatreHero />

      <div id="now" className="browse" tabIndex={-1}>
        {movies.length > 0 && (
          <Rail id="movies" title={`Recommended movies in ${cityName}`} href={cityPath(city, 'movies')}>
            {movies.map((e, i) => <MovieCard key={e.id} event={e} priority={i < 4} />)}
          </Rail>
        )}

        <aside className="promo" aria-label="Pricing">
          <GlassCard className="promo__card">
            <p className="promo__text">
              <strong>The fee is on the seat map.</strong> ₹30 a seat, shown next to every price before you pick, never added at checkout.
            </p>
          </GlassCard>
        </aside>

        {live.length > 0 && (
          <Rail id="live" title="Live events this week" href={cityPath(city, 'music')} linkLabel="See music">
            {live.map((e) => <LiveCard key={e.id} event={e} now={now} />)}
          </Rail>
        )}

        <section className="cats" aria-labelledby="cats-title">
          <h2 id="cats-title" className="rail__title">Explore by category</h2>
          <ul className="cats__grid">
            {CATEGORIES.map((c) => (
              <li key={c.slug}>
                <Link className="cat" href={cityPath(city, c.slug)} data-cat={c.slug}>
                  <GlassCard className="cat__glass" tint={0.25} blur={6}>
                    <span className="cat__label">{c.label}</span>
                    <span className="cat__count">{counts[c.slug] ? `${counts[c.slug]} on sale` : 'Coming soon'}</span>
                  </GlassCard>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {nights.length > 0 && (
          <Rail id="nights" title="Comedy and theatre nights" href={cityPath(city, 'comedy')} linkLabel="See comedy">
            {nights.map((e) => <LiveCard key={e.id} event={e} now={now} />)}
          </Rail>
        )}

        {events.length === 0 && <p className="browse__empty">Nothing is on sale in {cityName} yet. New shows are added every morning.</p>}
      </div>
    </>
  );
}
