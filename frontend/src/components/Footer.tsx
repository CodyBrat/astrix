import Link from 'next/link';
import { footer, nav, site } from '@/data/site';

export function Footer() {
  return (
    <footer className="footer">
      <div className="footer__inner">
        <nav className="footer__nav" aria-label="Footer">
          <Link className="link" href="/#now">{nav.now}</Link>
          <Link className="link" href="/#hold">{nav.hold}</Link>
          <Link className="link" href="/#cities">{nav.cities}</Link>
        </nav>
        <p className="footer__colophon">{footer.colophon}</p>
        <p className="footer__rights">{footer.rights}</p>
      </div>
      <p className="footer__ghost" aria-hidden="true">{site.name.toUpperCase()}</p>
    </footer>
  );
}
