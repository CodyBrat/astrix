import Link from 'next/link';
import { getCities, getCityEvents } from '@/lib/api';
import { cities as copy, site } from '@/data/site';

export async function Cities() {
  const list = await getCities();
  const counts = await Promise.all(list.map(async (c) => ({ city: c, n: (await getCityEvents(c.slug)).length })));
  counts.sort((a, b) => b.n - a.n || a.city.name.localeCompare(b.city.name));

  return (
    <section id="cities" className="cities" aria-labelledby="cities-title" tabIndex={-1}>
      <header className="cities__head grid">
        <p className="label">{copy.label}</p>
        <h2 id="cities-title" className="cities__title" data-split="lines">{copy.title}</h2>
      </header>
      <ul className="cities__list">
        {counts.map(({ city, n }) => (
          <li key={city.id} className="cities__row" data-live={n > 0 ? 'true' : 'false'} data-reveal="clip">
            {n > 0 && city.slug === site.city.slug ? (
              <Link className="cities__name cities__name--link" href="/#now">
                <span className="cities__word">{city.name}</span>
              </Link>
            ) : (
              <span className="cities__name">{city.name}</span>
            )}
            <span className="cities__count">{n > 0 ? copy.live(n) : copy.none}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
