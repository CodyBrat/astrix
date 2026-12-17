import type { MetadataRoute } from 'next';
import { getCities, getCityEvents } from '@/lib/api';
import { CATEGORIES, cityPath } from '@/lib/catalog';
import { site } from '@/data/site';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const cities = await getCities();
  const events = (await Promise.all(cities.map((c) => getCityEvents(c.slug)))).flat();
  const paths = new Set<string>();
  for (const c of cities) {
    paths.add(cityPath(c.slug));
    for (const cat of CATEGORIES) paths.add(cityPath(c.slug, cat.slug));
  }
  for (const e of events) paths.add(`/events/${e.id}`);
  return [...paths].map((path) => ({ url: `${site.url}${path}` }));
}
