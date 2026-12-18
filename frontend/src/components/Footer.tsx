import Link from 'next/link';
import { getCities, getCityEvents } from '@/lib/api';
import { CATEGORIES, cityPath, eventPath } from '@/lib/catalog';
import { footer, site } from '@/data/site';

/** Directory footer: every category per city and the titles on sale, like the big ticketing apps. */
export async function Footer() {
  const cities = await getCities();
  const mumbai = await getCityEvents('mumbai');
  const films = mumbai.filter((e) => e.kind === 'movie').slice(0, 8);
  return (
    <footer className="footer">
      <div className="footer__cols">
        <nav className="footer__col" aria-label="Categories">
          <h2 className="footer__head">Browse</h2>
          {CATEGORIES.map((c) => <Link key={c.slug} className="footer__link" href={cityPath('mumbai', c.slug)}>{c.label} in Mumbai</Link>)}
        </nav>
        <nav className="footer__col" aria-label="Films now showing">
          <h2 className="footer__head">Now showing in Mumbai</h2>
          {films.map((e) => <Link key={e.id} className="footer__link" href={eventPath(e.id)}>{e.title}</Link>)}
        </nav>
        <nav className="footer__col" aria-label="Cities">
          <h2 className="footer__head">Cities</h2>
          {cities.map((c) => <Link key={c.slug} className="footer__link" href={cityPath(c.slug)}>{c.name}</Link>)}
        </nav>
        <div className="footer__col">
          <h2 className="footer__head">How Astrix books</h2>
          <p className="footer__note">Your seat is held for {site.holdMinutes} minutes while you pay. The ₹30 booking fee sits next to every seat price. A seat is never sold twice, and a ticket admits once.</p>
        </div>
      </div>
      <div className="footer__base">
        <span className="footer__brand">{site.name.toUpperCase()}</span>
        <span>{footer.rights}</span>
        <a className="footer__credit" href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">{footer.tmdb}</a>
      </div>
    </footer>
  );
}
