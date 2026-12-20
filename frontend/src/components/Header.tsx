'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CATEGORIES, DEFAULT_CITY, cityPath, eventPath, type SearchItem } from '@/lib/catalog';
import { GlassButtonGroup, GlassButtonGroupItem } from '@/components/liquid-glass';
import { GlassDropdownMenu, GlassDropdownMenuContent, GlassDropdownMenuItem, GlassDropdownMenuTrigger } from '@/components/liquid-glass/glass-dropdown-menu';
import { GlassSearch, type GlassSearchLayer } from '@/components/liquid-glass/glass-search';
import { Asterisk } from './Asterisk';

export interface HeaderCity {
  slug: string;
  name: string;
  count: number;
}

type GlyphName = 'movies' | 'music' | 'comedy' | 'theatre' | 'sports' | 'search' | 'pin';

function Glyph({ name }: { name: GlyphName }) {
  return (
    <svg className="navg__glyph" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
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
 * The navbar in Liquid Glass: the mark stands apart, the five categories share one body of glass,
 * and search and the city sit beside them. Search opens a glass field whose layers (films, live
 * events) bud off as droplets while it waits; the city is a dropdown that swells out of its button.
 */
const NARROW = '(max-width: 640px)';
const watchNarrow = (change: () => void) => {
  const q = matchMedia(NARROW);
  q.addEventListener('change', change);
  return () => q.removeEventListener('change', change);
};

export function Header({ cities, index }: { cities: HeaderCity[]; index: SearchItem[] }) {
  // phones: the small glass (32 px) so the mark, five categories, search and city fit in 390 px
  const narrow = useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches, () => false);
  const size = narrow ? 'sm' : 'md';
  const pathname = usePathname();
  const router = useRouter();
  const segs = pathname.split('/').filter(Boolean);
  const citySlug = cities.some((c) => c.slug === segs[0]) ? segs[0]! : DEFAULT_CITY;
  const city = cities.find((c) => c.slug === citySlug) ?? { slug: citySlug, name: 'Mumbai', count: 0 };
  const activeCategory = CATEGORIES.find((c) => segs.includes(c.slug))?.slug;

  const wrap = useRef<HTMLDivElement>(null);
  const [searching, setSearching] = useState(false);
  const close = useCallback(() => setSearching(false), []);
  useDismiss(searching, wrap, close);
  useEffect(() => { setSearching(false); }, [pathname]);
  // the field takes the keyboard as soon as it arrives
  useEffect(() => {
    if (!searching) return;
    const t = setTimeout(() => wrap.current?.querySelector<HTMLInputElement>('.navg__search input')?.focus(), 60);
    return () => clearTimeout(t);
  }, [searching]);

  // one entry per event (this city's first), split into the two layers people think in
  const layers = useMemo<GlassSearchLayer[]>(() => {
    const seen = new Map<string, SearchItem>();
    for (const i of [...index].sort((a, b) => Number(b.city === citySlug) - Number(a.city === citySlug))) if (!seen.has(i.id)) seen.set(i.id, i);
    const all = [...seen.values()];
    const item = (i: SearchItem) => ({ value: i.id, label: i.title, description: i.meta, keywords: [i.kind] });
    return [
      { value: 'movies', label: 'Movies', icon: <Glyph name="movies" />, items: all.filter((i) => i.kind === 'movie').map(item) },
      { value: 'live', label: 'Live events', icon: <Glyph name="music" />, items: all.filter((i) => i.kind !== 'movie').map(item) },
    ];
  }, [index, citySlug]);

  return (
    <div className="dock-wrap" ref={wrap}>
      <nav className="navg" aria-label="Primary">
        <GlassButtonGroup size={size}>
          <GlassButtonGroup size={size} material="tinted" className="navg__mark bg-[#eef1e7] text-[#23261f]">
            <GlassButtonGroupItem asChild>
              <Link href={cityPath(citySlug)} aria-label="Astrix home"><Asterisk /></Link>
            </GlassButtonGroupItem>
          </GlassButtonGroup>

          <GlassButtonGroup size={size} material="clear" tint={0.35} aria-label="Categories">
            {CATEGORIES.map((c) => (
              <GlassButtonGroupItem key={c.slug} asChild className={activeCategory === c.slug ? 'navg__item is-current' : 'navg__item'}>
                <Link href={cityPath(citySlug, c.slug)} aria-current={activeCategory === c.slug ? 'page' : undefined}>
                  <Glyph name={c.slug as GlyphName} />
                  <span className="navg__label">{c.label}</span>
                </Link>
              </GlassButtonGroupItem>
            ))}
          </GlassButtonGroup>

          <GlassButtonGroup size={size} material="clear" tint={0.35}>
            <GlassButtonGroupItem reveal="Search" aria-expanded={searching} onClick={() => setSearching((v) => !v)}>
              <Glyph name="search" />
            </GlassButtonGroupItem>
          </GlassButtonGroup>

          <GlassDropdownMenu>
            <GlassButtonGroup size={size} material="clear" tint={0.35}>
              <GlassDropdownMenuTrigger asChild>
                <GlassButtonGroupItem className="navg__item" aria-label={`City: ${city.name}. Change city`}>
                  <Glyph name="pin" />
                  <span className="navg__label">{city.name}</span>
                </GlassButtonGroupItem>
              </GlassDropdownMenuTrigger>
            </GlassButtonGroup>
            <GlassDropdownMenuContent>
              {cities.map((c) => (
                <GlassDropdownMenuItem key={c.slug} onSelect={() => router.push(cityPath(c.slug))}>
                  <span className="navg__city">{c.name}</span>
                  <span className="navg__count">{c.slug === citySlug ? 'Current' : c.count ? `${c.count} on sale` : 'Soon'}</span>
                </GlassDropdownMenuItem>
              ))}
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
        </GlassButtonGroup>
      </nav>

      {searching && (
        <div className="navg__search" role="search">
          <GlassSearch
            arrive
            label="Search films, gigs and more"
            placeholder="Search films, gigs and more"
            layers={layers}
            layersAfter={900}
            empty="Nothing matches that yet."
            className="w-full"
            onAction={(item) => { setSearching(false); router.push(eventPath(item.value)); }}
          />
        </div>
      )}
    </div>
  );
}
