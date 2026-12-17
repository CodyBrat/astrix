import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Explore } from '@/components/browse/Explore';
import { getCities } from '@/lib/api';
import { CATEGORIES, DEFAULT_CITY, categoryBySlug } from '@/lib/catalog';

export async function generateStaticParams() {
  const cities = (await getCities()).filter((c) => c.slug !== DEFAULT_CITY);
  const params = cities.flatMap((c) => CATEGORIES.map((cat) => ({ city: c.slug, category: cat.slug })));
  return params.length ? params : [{ city: 'none', category: 'movies' }];
}

export async function generateMetadata({ params }: PageProps<'/[city]/[category]'>): Promise<Metadata> {
  const { city, category } = await params;
  const cat = categoryBySlug(category);
  const c = (await getCities()).find((x) => x.slug === city);
  return cat && c ? { title: `${cat.label} in ${c.name}`, description: `Book ${cat.label.toLowerCase()} in ${c.name} on Astrix, with every fee shown before you pick a seat.` } : { title: 'Not found' };
}

export default async function CityCategory({ params }: PageProps<'/[city]/[category]'>) {
  const { city, category } = await params;
  const cat = categoryBySlug(category);
  const cities = await getCities();
  if (!cat || !cities.some((c) => c.slug === city)) notFound();
  return <Explore city={city} category={cat} />;
}
