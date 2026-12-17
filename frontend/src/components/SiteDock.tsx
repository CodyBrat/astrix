'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { onScroll } from '@/engine';
import { nav as copy } from '@/data/site';
import { Asterisk } from './Asterisk';

const ITEMS = [
  { href: '/#now', id: 'now', label: copy.now, glyph: 'ticket' },
  { href: '/#hold', id: 'hold', label: copy.hold, glyph: 'seat' },
  { href: '/#cities', id: 'cities', label: copy.cities, glyph: 'pin' },
] as const;

function Glyph({ name }: { name: 'ticket' | 'seat' | 'pin' | 'enter' }) {
  return (
    <svg className="dock__glyph" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {name === 'ticket' && (
        <>
          <path d="M2.5 6.2V4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v1.7a1.8 1.8 0 0 0 0 3.6v1.7a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V9.8a1.8 1.8 0 0 0 0-3.6Z" />
          <path d="M10.2 4.3v1.2M10.2 7.4v1.2M10.2 10.5v1.2" />
        </>
      )}
      {name === 'seat' && (
        <>
          <path d="M4.6 8.4V4.3a1.3 1.3 0 0 1 1.3-1.3h4.2a1.3 1.3 0 0 1 1.3 1.3v4.1" />
          <path d="M3 8.4h10v2.7H3z" />
          <path d="M4.3 11.1v2M11.7 11.1v2" />
        </>
      )}
      {name === 'pin' && (
        <>
          <path d="M8 14s4.2-3.7 4.2-7.1a4.2 4.2 0 0 0-8.4 0C3.8 10.3 8 14 8 14Z" />
          <circle cx="8" cy="6.9" r="1.5" />
        </>
      )}
      {name === 'enter' && (
        <>
          <path d="M6.6 2.5h5.1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6.6" />
          <path d="M2.6 8h6.6" />
          <path d="m7 5.6 2.4 2.4L7 10.4" />
        </>
      )}
    </svg>
  );
}

/**
 * The site dock: a glass capsule with a pale mark tile; the section in view wears the paper.
 */
export function SiteDock() {
  const pathname = usePathname();
  const home = pathname === '/';
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    if (!home) {
      setActive(null);
      return;
    }
    const update = () => {
      let current: string | null = null;
      for (const item of ITEMS) {
        const el = document.getElementById(item.id);
        if (el && el.getBoundingClientRect().top < innerHeight * 0.45) current = item.id;
      }
      setActive(current);
    };
    update();
    const off = onScroll(update);
    addEventListener('scroll', update, { passive: true });
    addEventListener('resize', update);
    return () => {
      off();
      removeEventListener('scroll', update);
      removeEventListener('resize', update);
    };
  }, [home]);

  return (
    <div className="dock-wrap">
      <nav className="dock" aria-label="Primary">
        <Link className="dock__item dock__mark" href="/" aria-label={copy.home}>
          <Asterisk />
        </Link>
        {ITEMS.map((item) => (
          <Link
            key={item.id}
            className="dock__item"
            href={item.href}
            aria-current={active === item.id ? 'location' : undefined}
          >
            <span className="dock__fill" aria-hidden="true" />
            <Glyph name={item.glyph} />
            <span className="dock__label">{item.label}</span>
          </Link>
        ))}
        <Link className="dock__item dock__item--enter" href="/#now">
          <span className="dock__fill" aria-hidden="true" />
          <Glyph name="enter" />
          <span className="dock__label">{copy.book}</span>
        </Link>
      </nav>
    </div>
  );
}
