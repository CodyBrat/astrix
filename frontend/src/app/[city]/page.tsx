import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CityHome } from '@/components/browse/CityHome';
import { Explore } from '@/components/browse/Explore';
import { getCities } from '@/lib/api';
import { CATEGORIES, DEFAULT_CITY, categoryBySlug } from '@/lib/catalog';

// One segment is either another city (/bengaluru) or a category in the default city (/movies).
export async function generateStaticParams() {
  const cities = await getCities();
  return [
    ...cities.filter((c) => c.slug !== DEFAULT_CITY).map((c) => ({ city: c.slug })),
    ...CATEGORIES.map((c) => ({ city: c.slug })),
  ];
}

export async function generateMetadata({ params }: PageProps<'/[city]'>): Promise<Metadata> {
  const { city } = await params;
  const cat = categoryBySlug(city);
  if (cat) return { title: `${cat.label} in Mumbai`, description: `Book ${cat.label.toLowerCase()} in Mumbai on Astrix: showtimes, venues and prices with the booking fee shown up front.` };
  const c = (await getCities()).find((x) => x.slug === city);
  return c ? { title: `Tickets in ${c.name}`, description: `Films, gigs, comedy, plays and sport in ${c.name}. Pick your exact seat and see the whole price first on Astrix.` } : { title: 'Not found' };
}

export default async function CityOrCategory({ params }: PageProps<'/[city]'>) {
  const { city } = await params;
  const cat = categoryBySlug(city);
  if (cat) return <Explore city={DEFAULT_CITY} category={cat} />;
  const cities = await getCities();
  if (!cities.some((c) => c.slug === city) || city === DEFAULT_CITY) notFound();
  return <CityHome city={city} />;
}
