import type { Metadata } from 'next';
import { CityHome } from '@/components/browse/CityHome';
import { DEFAULT_CITY } from '@/lib/catalog';

// The layout's relative canonical ('./') resolves to /index for the root page on Vercel, so the
// home page states its own.
export const metadata: Metadata = { alternates: { canonical: '/' } };

export default function Home() {
  return <CityHome city={DEFAULT_CITY} />;
}
