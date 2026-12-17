'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CATEGORIES, DEFAULT_CITY, cityPath, eventPath, type SearchItem } from '@/lib/catalog';
import { Asterisk } from './Asterisk';

export interface HeaderCity {
  slug: string;
  name: string;
  count: number;
}

type GlyphName = 'movies' | 'music' | 'comedy' | 'theatre' | 'sports' | 'search' | 'pin';

function Glyph({ name }: { name: GlyphName }) {
  return (
    <svg className="dock__glyph" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {name === 'movies' && (
        <>
          <path d="M2.5 6.2V4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v1.7a1.8 1.8 0 0 0 0 3.6v1.7a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V9.8a1.8 1.8 0 0 0 0-3.6Z" />
          <path d="M10.2 4.3v1.2M10.2 7.4v1.2M10.2 10.5v1.2" />
        </>
      )}
      {name === 'music' && (
        <>
          <path d="M6 12.2V3.6l7-1.4v8.6" />
          <circle cx="4.4" cy="12.2" r="1.6" />
          <circle cx="11.4" cy="10.8" r="1.6" />
        </>
      )}
      {name === 'comedy' && (
        <>
          <rect x="5.6" y="1.8" width="4.8" height="7.6" rx="2.4" />
          <path d="M3.6 7.6a4.4 4.4 0 0 0 8.8 0M8 12v2.2M5.8 14.2h4.4" />
        </>
      )}
      {name === 'theatre' && (
        <>
          <path d="M2.6 3.2c3.6 1.2 7.2 1.2 10.8 0v4.2c0 3-2.4 5.4-5.4 5.4S2.6 10.4 2.6 7.4Z" />
          <path d="M5.4 6.4h.01M10.6 6.4h.01M5.8 9.2c1.4 1 3 1 4.4 0" />
        </>
      )}
      {name === 'sports' && (
        <>
          <circle cx="8" cy="8" r="5.6" />
          <path d="m8 5.2 2.6 1.9-1 3H6.4l-1-3Z" />
          <path d="M8 2.4v2.8M13.3 6.4l-2.7.7M11.4 12.6 9.6 10.1M4.6 12.6l1.8-2.5M2.7 6.4l2.7.7" />
        </>
      )}
      {name === 'search' && (
        <>
          <circle cx="7" cy="7" r="4.4" />
          <path d="m10.4 10.4 3.2 3.2" />
        </>
      )}
      {name === 'pin' && (
        <>
          <path d="M8 14s4.2-3.7 4.2-7.1a4.2 4.2 0 0 0-8.4 0C3.8 10.3 8 14 8 14Z" />
          <circle cx="8" cy="6.9" r="1.5" />
        </>
      )}
    </svg>
  );
}

/** Closes a panel on Escape or on a pointer press outside `ref`. */
function useDismiss(open: boolean, ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    addEventListener('keydown', onKey);
    addEventListener('pointerdown', onDown);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('pointerdown', onDown);
    };
  }, [open, ref, close]);
}

/**
 * The floating dock: glass capsule, pale asterisk tile, and the categories as glyph pills that
 * flood with paper. Search and the city picker open panels that hang below the capsule.
 */
export function Header({ cities, index }: { cities: HeaderCity[]; index: SearchItem[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const segs = pathname.split('/').filter(Boolean);
  const citySlug = cities.some((c) => c.slug === segs[0]) ? segs[0]! : DEFAULT_CITY;
  const city = cities.find((c) => c.slug === citySlug) ?? { slug: citySlug, name: 'Mumbai', count: 0 };
  const activeCategory = CATEGORIES.find((c) => segs.includes(c.slug))?.slug;

  const wrap = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<'search' | 'city' | null>(null);
  const close = useMemo(() => () => setPanel(null), []);
  useDismiss(panel !== null, wrap, close);
  useEffect(() => { setPanel(null); }, [pathname]);

  // ── search ──
  const [q, setQ] = useState('');
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  useEffect(() => { if (panel === 'search') input.current?.focus(); }, [panel]);
  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [];
    const seen = new Set<string>();
    return index
      .filter((i) => i.title.toLowerCase().includes(term) || i.meta.toLowerCase().includes(term))
      .sort((a, b) => Number(b.city === citySlug) - Number(a.city === citySlug))
      .filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)))
      .slice(0, 8);
  }, [q, index, citySlug]);
  const go = (item: SearchItem) => {
    setPanel(null);
    setQ('');
    router.push(eventPath(item.id));
  };

  return (
    <div className="dock-wrap" ref={wrap}>
      <nav className="dock" aria-label="Primary">
        <Link className="dock__item dock__mark" href={cityPath(citySlug)} aria-label="Astrix home">
          <Asterisk />
        </Link>
        {CATEGORIES.map((c) => (
          <Link key={c.slug} className="dock__item" href={cityPath(citySlug, c.slug)} aria-current={activeCategory === c.slug ? 'page' : undefined}>
            <span className="dock__fill" aria-hidden="true" />
            <Glyph name={c.slug} />
            <span className="dock__label">{c.label}</span>
          </Link>
        ))}
        <button
          type="button"
          className="dock__item"
          aria-label="Search"
          aria-expanded={panel === 'search'}
          onClick={() => setPanel((p) => (p === 'search' ? null : 'search'))}
        >
          <span className="dock__fill" aria-hidden="true" />
          <Glyph name="search" />
        </button>
        <button
          type="button"
          className="dock__item dock__item--enter"
          aria-label={`City: ${city.name}. Change city`}
          aria-expanded={panel === 'city'}
          onClick={() => setPanel((p) => (p === 'city' ? null : 'city'))}
        >
          <span className="dock__fill" aria-hidden="true" />
          <Glyph name="pin" />
          <span className="dock__label">{city.name}</span>
        </button>
      </nav>

      {panel === 'search' && (
        <div className="dock-panel dock-panel--search" role="search">
          <div className="search">
            <svg className="search__icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.4" /><path d="m10.4 10.4 3.2 3.2" /></svg>
            <input
              ref={input}
              className="search__input"
              type="search"
              placeholder="Search films, gigs and more"
              aria-label="Search events"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={results[cursor] ? `${listId}-${cursor}` : undefined}
              value={q}
              onChange={(e) => { setQ(e.target.value); setCursor(0); }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
                else if (e.key === 'Enter' && results[cursor]) { e.preventDefault(); go(results[cursor]!); }
              }}
            />
          </div>
          {q.trim() && (
            <ul id={listId} className="search__list" role="listbox">
              {results.length === 0 && <li className="search__empty">Nothing matches &ldquo;{q.trim()}&rdquo;</li>}
              {results.map((r, i) => (
                <li
                  key={r.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === cursor}
                  className="search__item"
                  onMouseDown={(e) => { e.preventDefault(); go(r); }}
                  onMouseEnter={() => setCursor(i)}
                >
                  <span className="search__title">{r.title}</span>
                  <span className="search__meta">{r.meta}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {panel === 'city' && (
        <ul className="dock-panel dock-panel--city">
          {cities.map((c) => (
            <li key={c.slug}>
              <Link className="city__item" href={cityPath(c.slug)} aria-current={c.slug === citySlug ? 'true' : undefined}>
                <span>{c.name}</span>
                <span className="city__count">{c.count ? `${c.count} on sale` : 'Soon'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
