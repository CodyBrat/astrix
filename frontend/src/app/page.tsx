import { CityHome } from '@/components/browse/CityHome';
import { DEFAULT_CITY } from '@/lib/catalog';

export default function Home() {
  return <CityHome city={DEFAULT_CITY} />;
}
