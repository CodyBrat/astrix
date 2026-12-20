'use client';
import { useMemo, useState } from 'react';
import type { EventSummary } from '@/lib/api';
import { localDate } from '@/lib/format';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { GlassMenu, GlassMenuCheckboxItem, GlassMenuContent, GlassMenuGroup, GlassMenuLabel, GlassMenuTrigger } from '@/components/liquid-glass/glass-menu';
import { GlassDateReel } from '@/components/liquid-glass/glass-date-reel';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassDialogTrigger,
} from '@/components/liquid-glass/glass-dialog';
import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { LiveCard, MovieCard } from './Cards';

type Sort = 'soonest' | 'price' | 'rating';
const GREEN = '#2f8a3a';

/**
 * A category's events with Liquid Glass filters, every one of them on data the events carry: sort
 * (tabs with a travelling lens), language (a select), genres (a menu of checkbox items), the latest
 * next show (a date reel in a dialog), a price ceiling (a range slider) and today only (a switch).
 */
export function ExploreGrid({ events, portrait, now, empty }: { events: EventSummary[]; portrait: boolean; now: string; empty: string }) {
  const nowDate = new Date(now);
  const today = localDate(nowDate);
  const lastDay = localDate(new Date(nowDate.getTime() + 6 * 86_400_000));
  const languages = useMemo(() => [...new Set(events.map((e) => e.language).filter(Boolean) as string[])].sort(), [events]);
  const genres = useMemo(() => [...new Set(events.flatMap((e) => e.genres))].sort(), [events]);
  const prices = events.map((e) => e.min_price_paise).filter((n): n is number => n != null);
  const floorRs = prices.length ? Math.floor(Math.min(...prices) / 100) : 0;
  const ceilRs = prices.length ? Math.ceil(Math.max(...prices) / 100) : 0;

  const [sort, setSort] = useState<Sort>('soonest');
  const [lang, setLang] = useState<string>('all');
  const [picked, setPicked] = useState<string[]>([]);
  const [maxPrice, setMaxPrice] = useState(ceilRs);
  const [todayOnly, setTodayOnly] = useState(false);
  const [by, setBy] = useState<string | null>(null);

  const dayOf = (e: EventSummary) => localDate(new Date(e.next_show_at));
  const shown = events
    .filter((e) => lang === 'all' || e.language === lang)
    .filter((e) => picked.length === 0 || picked.some((g) => e.genres.includes(g)))
    .filter((e) => e.min_price_paise == null || e.min_price_paise / 100 <= maxPrice)
    .filter((e) => !todayOnly || dayOf(e) === today)
    .filter((e) => !by || dayOf(e) <= by)
    .sort((a, b) =>
      sort === 'price'
        ? (a.min_price_paise ?? Infinity) - (b.min_price_paise ?? Infinity)
        : sort === 'rating'
          ? Number(b.rating ?? 0) - Number(a.rating ?? 0)
          : a.next_show_at.localeCompare(b.next_show_at),
    );
  const active = lang !== 'all' || picked.length > 0 || maxPrice < ceilRs || todayOnly || by !== null;
  const clear = () => {
    setLang('all');
    setPicked([]);
    setMaxPrice(ceilRs);
    setTodayOnly(false);
    setBy(null);
  };
  const byLabel = by ? (by === today ? 'today' : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${by}T00:00:00Z`))) : null;

  const sortOptions = [
    { value: 'soonest' as const, label: 'Soonest' },
    { value: 'price' as const, label: 'Lowest price' },
    ...(portrait ? [{ value: 'rating' as const, label: 'Top rated' }] : []),
  ];

  return (
    <>
      {events.length > 0 && (
        <div className="explore__filters glassbar">
          <GlassTabs aria-label="Sort" size="sm" value={sort} onValueChange={setSort} options={sortOptions} />

          {languages.length > 1 && (
            <GlassSelect
              label="Language"
              value={lang}
              onValueChange={(v) => setLang(v ?? 'all')}
              options={[{ value: 'all', label: 'All languages' }, ...languages.map((l) => ({ value: l, label: l }))]}
              className="glassbar__select"
            />
          )}

          {genres.length > 1 && (
            <GlassMenu>
              <GlassMenuTrigger className="glassbar__trigger">{picked.length ? `Genres · ${picked.length}` : 'Genres'}</GlassMenuTrigger>
              <GlassMenuContent>
                <GlassMenuGroup>
                <GlassMenuLabel>Pick any</GlassMenuLabel>
                {genres.map((g) => (
                  <GlassMenuCheckboxItem
                    key={g}
                    value={g}
                    checked={picked.includes(g)}
                    onCheckedChange={(on) => setPicked((cur) => (on ? [...cur, g] : cur.filter((x) => x !== g)))}
                  >
                    {g}
                  </GlassMenuCheckboxItem>
                ))}
                </GlassMenuGroup>
              </GlassMenuContent>
            </GlassMenu>
          )}

          <GlassDialog>
            <GlassDialogTrigger size="md">{byLabel ? `Showing by ${byLabel}` : 'Any date'}</GlassDialogTrigger>
            <GlassDialogContent className="reel-glass">
              <GlassDialogTitle>Next show by</GlassDialogTitle>
              <GlassDialogDescription>Only what has a show on or before this date.</GlassDialogDescription>
              <div className="reel-glass__wheels">
                <GlassDateReel
                  mode="date"
                  aria-label="Next show by"
                  min={today}
                  max={lastDay}
                  value={by ?? today}
                  onValueChange={(v) => setBy(typeof v === 'string' && v ? v.slice(0, 10) : null)}
                />
              </div>
              <GlassDialogFooter>
                <GlassDialogClose onClick={() => setBy(null)}>Any date</GlassDialogClose>
                <GlassDialogClose variant="solid" onClick={() => setBy((cur) => cur ?? today)}>Done</GlassDialogClose>
              </GlassDialogFooter>
            </GlassDialogContent>
          </GlassDialog>

          {ceilRs > floorRs && (
            <div className="glassbar__price">
              <RangeSlider
                label={`Up to ₹${maxPrice}`}
                min={floorRs}
                max={ceilRs}
                step={10}
                value={maxPrice}
                onChange={setMaxPrice}
                theme="dark"
                color={GREEN}
                size="sm"
                startIcon="none"
                endIcon="none"
              />
            </div>
          )}

          <Switch label="Showing today" checked={todayOnly} onChange={setTodayOnly} theme="dark" color={GREEN} size="sm" />

          {active && <GlassButton size="sm" onClick={clear}>Clear filters</GlassButton>}
        </div>
      )}

      {events.length > 0 && (
        <p className="explore__count" aria-live="polite">
          {shown.length === events.length ? `${events.length} on sale` : `${shown.length} of ${events.length}`}
        </p>
      )}

      {shown.length === 0 ? (
        <p className="browse__empty">{events.length ? 'Nothing matches those filters.' : empty}</p>
      ) : (
        <ul className={`grid-cards ${portrait ? 'grid-cards--portrait' : 'grid-cards--live'}`}>
          {shown.map((e) => (
            <li key={e.id}>{portrait ? <MovieCard event={e} /> : <LiveCard event={e} now={nowDate} />}</li>
          ))}
        </ul>
      )}
    </>
  );
}
