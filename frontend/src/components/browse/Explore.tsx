import { getCities, getCityEvents } from '@/lib/api';
import type { Category } from '@/lib/catalog';
import { serverNow } from '@/lib/now';
import { ExploreGrid } from './ExploreGrid';

export async function Explore({ city, category }: { city: string; category: Category }) {
  const [events, cities, now] = await Promise.all([getCityEvents(city), getCities(), serverNow()]);
  const cityName = cities.find((c) => c.slug === city)?.name ?? city;
  const list = events.filter((e) => e.kind === category.kind);
  return (
    <section className="explore" aria-labelledby="explore-title">
      <h1 id="explore-title" className="explore__title">
        {category.label} in {cityName}
      </h1>
      <ExploreGrid events={list} portrait={category.kind === 'movie'} now={now.toISOString()} empty={`No ${category.label.toLowerCase()} on sale in ${cityName} right now.`} />
    </section>
  );
}
