import type { MetadataRoute } from 'next';
import { getCityEvents } from '@/lib/api';
import { site } from '@/data/site';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const events = await getCityEvents(site.city.slug);
  return ['/', ...events.map((e) => `/events/${e.id}`)].map((path) => ({ url: `${site.url}${path}` }));
}
