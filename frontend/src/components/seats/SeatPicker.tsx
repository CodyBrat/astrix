'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { GlassBadge, GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassCounter, GlassSlideToConfirm, GlassTabs } from '@/components/liquid-glass';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  createDialogController,
} from '@/components/liquid-glass/glass-dialog';
import { GlassPopover, GlassPopoverContent, GlassPopoverDescription, GlassPopoverTitle, GlassPopoverTrigger } from '@/components/liquid-glass/glass-popover';
import { toast } from '@/components/liquid-glass/glass-toast';
import { sweepFrom, sweepPage } from '@/components/liquid-glass/glass-sweep';
import { categoryLimit, pick, seatLabel, stillFree, type Seat, type SeatMap } from '@/lib/seatmap';
import { dayLabel, rupees, timeOf } from '@/lib/format';
import { SignIn, createSignIn } from './SignIn';

const REFRESH_MS = 15_000;
/** The sweep that lands a hold: the site's greens, deep to pale. */
const HELD_SWEEP = ['#1d3b22', '#2f8a3a', '#86c36b', '#e4f3dc'];
const rupeesFormat: Intl.NumberFormatOptions = { style: 'currency', currency: 'INR', maximumFractionDigits: 0 };
const NARROW = '(max-width: 560px)';
const watchNarrow = (change: () => void) => {
  const q = matchMedia(NARROW);
  q.addEventListener('change', change);
  return () => q.removeEventListener('change', change);
};

interface HeldBooking {
  id: string;
  expiresAt: string;
  seats: { id: number; row: string; number: number }[];
  amount: { subtotalPaise: number; feePaise: number; totalPaise: number };
}
type ApiError = { error?: { code?: string; message?: string; details?: { unavailableSeatIds?: number[] } } };

/** One line of the grid: a row of seats, or a heading where the category (or section) changes. */
type Line = { kind: 'heading'; key: string; text: string; price: string } | { kind: 'row'; key: string; label: string; y: number; section: string };

export function SeatPicker({ initial, eventHref, booking }: { initial: SeatMap; eventHref: string; booking: boolean }) {
  const [map, setMap] = useState(initial);
  const [quantity, setQuantity] = useState<number | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(26);
  const [busy, setBusy] = useState(false);
  // "How many seats?" rises first, BookMyShow style: a glass dialog with a travelling lens
  const [qtyDialog] = useState(() => createDialogController<void, 'ok'>());
  const [draftQty, setDraftQty] = useState(2);
  const draftRef = useRef(2);
  draftRef.current = draftQty;
  const [signIn] = useState(createSignIn);
  const [slideError, setSlideError] = useState('Could not hold them. Slide again');
  const [slideKey, setSlideKey] = useState(0);
  const narrow = useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches, () => false);
  useEffect(() => {
    const t = setTimeout(() => { void qtyDialog.open(); }, 450); // once the page has settled
    return () => clearTimeout(t);
  }, [qtyDialog]);  const [held, setHeld] = useState<HeldBooking | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!booking) return;
    fetch('/api/session', { cache: 'no-store' })
      .then((r) => r.json() as Promise<{ signedIn: boolean }>)
      .then((s) => setSignedIn(s.signedIn))
      .catch(() => setSignedIn(null));
  }, [booking]);
  const frame = useRef<HTMLDivElement>(null);

  // focus mode: the dock and footer step aside only while this screen is showing. A flag on <html>,
  // not a :has(.seats) rule, because Next keeps a left page in the DOM (hidden) for instant back.
  useEffect(() => {
    document.documentElement.dataset.focus = 'seats';
    return () => { delete document.documentElement.dataset.focus; };
  }, []);

  const byId = useMemo(() => new Map(map.seats.map((s) => [s.id, s])), [map]);
  const catOf = useCallback((code: string) => map.categories.find((c) => c.code === code)!, [map]);
  const picked = selected.map((id) => byId.get(id)).filter((s): s is Seat => !!s);
  const subtotal = picked.reduce((n, s) => n + s.pricePaise, 0);
  const fee = picked.length * map.pricing.convenienceFeePaisePerSeat;
  const complete = quantity !== null && picked.length === quantity;

  // ── live refresh: re-read the map so taken seats show up, and drop any selected seat that went ──
  const refresh = useCallback(async () => {
    const res = await fetch(`/api/shows/${map.show.id}/seats`, { cache: 'no-store' }).catch(() => null);
    if (!res?.ok) return;
    const next = (await res.json()) as SeatMap;
    setMap(next);
    setSelected((cur) => {
      const kept = stillFree(next, cur);
      if (kept.length !== cur.length) toast('Someone just took a seat you picked', { description: 'Please pick again.' });
      return kept;
    });
  }, [map.show.id]);

  useEffect(() => {
    if (held) return;
    const tick = () => { if (!document.hidden) void refresh(); };
    const t = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [refresh, held]);

  // ── seat size: fit the whole hall into the frame (width and height), then zoom scales it ──
  const lineExtra = useMemo(() => {
    let n = 0, last = '';
    for (const r of map.rows) {
      const first = map.seats.find((x) => x.y === r.y);
      const key = `${r.section}/${first?.type}`;
      if (key !== last) { n++; last = key; }
    }
    return n + 2; // headings, plus the screen
  }, [map]);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e!.contentRect;
      // a row is `cols` seats, a gap of 0.16 seat between each, and a 1.1-seat label at both ends
      const byWidth = (width - 20) / (map.grid.columns * 1.16 + 2.4);
      const byHeight = (height - 24) / ((map.rows.length + lineExtra) * 1.24 + 3);
      setFit(Math.max(11, Math.min(34, Math.floor(Math.min(byWidth, byHeight)))));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [map.grid.columns, map.rows.length, lineExtra]);

  // ── the grid's lines: a heading whenever the category or section changes, then the row ──
  const lines = useMemo<Line[]>(() => {
    const out: Line[] = [];
    let last = '';
    for (const r of map.rows) {
      const first = map.seats.find((s) => s.y === r.y);
      if (!first) continue;
      const key = `${r.section}/${first.type}`;
      if (key !== last) {
        const c = catOf(first.type);
        const name = r.section !== 'MAIN' && !c.name.toUpperCase().includes(r.section) ? `${r.section} · ${c.name}` : c.name;
        out.push({ kind: 'heading', key: `h-${r.y}`, text: name, price: rupees(c.minPricePaise) });
        last = key;
      }
      out.push({ kind: 'row', key: `r-${r.y}`, label: r.label, y: r.y, section: r.section });
    }
    return out;
  }, [map, catOf]);
  const seatsByRow = useMemo(() => {
    const m = new Map<number, Seat[]>();
    for (const s of map.seats) m.set(s.y, [...(m.get(s.y) ?? []), s]);
    return m;
  }, [map]);

  function chooseQuantity(n: number) {
    setQuantity(n);
    setSelected((cur) => (cur.length > n ? [] : cur));
    if (category && categoryLimit(map, catOf(category)) < n) setCategory(null);
  }

  function tap(seat: Seat) {
    if (held) return;
    if (quantity === null) {
      void qtyDialog.open();
      return;
    }
    const c = catOf(seat.type);
    const limit = categoryLimit(map, c);
    if (quantity > limit) {
      toast(`${c.name}: at most ${limit} per booking`, { description: `Choose ${limit} or fewer seats, or another category.` });
      return;
    }
    // a seat in another category starts a new selection there
    let base = selected;
    if (picked.length && picked[0]!.type !== seat.type) base = [];
    if (category !== seat.type) setCategory(seat.type);
    const res = pick(map, base, seat, quantity);
    setSelected(res.selected);
    const addsAccessible = !selected.includes(seat.id) && res.selected.includes(seat.id) && seat.accessible;
    if (res.message) toast(res.message);
    else if (addsAccessible) toast(`${seatLabel(seat)} is a wheelchair space`, { description: map.show.screen.notes ?? undefined });
  }

  /** Signs in through the glass dialog; resolves once signed in, throws if the visitor cancels. */
  async function ensureSignedIn() {
    const { returnValue } = await signIn.open();
    if (returnValue !== 'signed-in') {
      setSlideError('Sign in to hold your seats. Slide again');
      throw new Error('not signed in');
    }
    setSignedIn(true);
  }

  /** What the slide runs: the thumb stays pending until this settles, and springs back if it throws. */
  async function holdSeats(): Promise<void> {
    if (signedIn === false) await ensureSignedIn();
    const attempt = () =>
      fetch(`/api/shows/${map.show.id}/holds`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({ seatIds: selected }),
      });
    let res = await attempt();
    if (res.status === 401) { // the session lapsed (12 hours) since the page loaded
      setSignedIn(false);
      await ensureSignedIn();
      res = await attempt();
    }
    const body = (await res.json().catch(() => ({}))) as HeldBooking & ApiError;
    if (!res.ok) {
      if (body.error?.code === 'SEATS_UNAVAILABLE') {
        const lost = new Set(body.error.details?.unavailableSeatIds ?? []);
        setSelected((cur) => cur.filter((id) => !lost.has(id)));
        await refresh();
      }
      const message = body.error?.message ?? 'Could not hold those seats. Please try again.';
      setSlideError('Pick again, then slide');
      toast.error(message);
      throw new Error(message);
    }
    const seatsText = body.seats.map((x) => `${x.row}${x.number}`).join(', ');
    // the one moment that turns the whole screen: a band of green crosses it and the hold is there
    const slide = document.querySelector('.seats__slide');
    const played = slide && sweepPage({ ...sweepFrom(slide, 'center'), colors: HELD_SWEEP, work: Promise.resolve(), change: () => setHeld(body) });
    if (!played) setHeld(body);
    toast.success('Seats held for 8 minutes', { description: `${seatsText} · ${rupees(body.amount.totalPaise)}` });
  }

  async function release() {
    if (!held) return;
    setBusy(true);
    await fetch(`/api/bookings/${held.id}/hold`, { method: 'DELETE' }).catch(() => null);
    setHeld(null);
    setSelected([]);
    setSlideKey((k) => k + 1);
    setBusy(false);
    toast('Your seats were released');
    void refresh();
  }

  const screenEl = (
    <div className="hall__screen" data-position={map.show.screen.position} aria-hidden="true">
      <svg viewBox="0 0 400 24" preserveAspectRatio="none"><path d="M4 20 Q200 -6 396 20" /></svg>
      <span>{map.show.event.kind === 'movie' ? 'Screen this way' : 'Stage this way'}</span>
    </div>
  );

  const seatWord = (n: number) => `${n} seat${n === 1 ? '' : 's'}`;

  return (
    <article className="seats">
      <header className="seats__head">
        <GlassButton asChild size="sm" className="seats__back">
          <Link href={eventHref} aria-label={`Back to ${map.show.event.title}`}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6" /></svg>
          </Link>
        </GlassButton>
        <div className="seats__ident">
          <h1 className="seats__title">{map.show.event.title}</h1>
          <p className="seats__meta">{map.show.venue.name} · {map.show.screen.name} · {dayLabel(map.show.startsAt)}, {timeOf(map.show.startsAt)}</p>
        </div>
        {!booking && (
          <span className="seats__preview" title="Seats are simulated. Booking opens when the Astrix backend is live.">
            <GlassBadge className="w-[132px] bg-[#c9de7e] text-[#23261f]" dotColor="#4f6a2a" speed={0.25}>Preview</GlassBadge>
          </span>
        )}
        <div className="seats__tools">
          <GlassButton
            size="sm"
            disabled={!!held}
            onClick={() => { void qtyDialog.open(); }}
            icon={<svg className="seats__icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 9V6.5A2.5 2.5 0 0 1 7.5 4h5A2.5 2.5 0 0 1 15 6.5V9M3.5 9h13v4.5h-13zM5 13.5V16M15 13.5V16" /></svg>}
            iconPosition="start"
          >
            {quantity ? seatWord(quantity) : 'How many?'}
          </GlassButton>
          <GlassButtonGroup size="sm" material="clear" aria-label="Zoom">
            <GlassButtonGroupItem reveal="Zoom out" disabled={zoom <= 0.7} onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.15).toFixed(2)))}>−</GlassButtonGroupItem>
            <GlassButtonGroupItem reveal="Zoom in" disabled={zoom >= 1.8} onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.15).toFixed(2)))}>+</GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>
      </header>

      <section className="hall" aria-label="Seat map">
        <div ref={frame} className="hall__frame" data-locked={quantity === null || undefined}>
          <div className="hall__plan" style={{ ['--seat' as string]: `${Math.round(fit * zoom)}px`, ['--cols' as string]: map.grid.columns }}>
            {map.show.screen.position === 'top' && screenEl}
            {lines.map((line) =>
              line.kind === 'heading' ? (
                <p key={line.key} className="hall__heading"><span>{line.text}</span> {line.price}</p>
              ) : (
                <div key={line.key} className="hall__row">
                  <span className="hall__rowlabel" aria-hidden="true">{line.label}</span>
                  <div className="hall__cells">
                    {(seatsByRow.get(line.y) ?? []).map((s) => {
                      const isSel = selected.includes(s.id);
                      const taken = s.status !== 'available';
                      const dim = !isSel && !taken && category !== null && s.type !== category;
                      const c = catOf(s.type);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          className="seat"
                          style={{ gridColumn: s.x + 1 }}
                          data-state={isSel ? 'selected' : taken ? 'taken' : dim ? 'dim' : 'available'}
                          data-accessible={s.accessible || undefined}
                          data-group={s.groupKey ? 'y' : undefined}
                          disabled={taken || !!held}
                          aria-pressed={isSel}
                          aria-label={`Row ${s.row} seat ${s.number}, ${c.name}, ${rupees(s.pricePaise)}${s.accessible ? ', wheelchair space' : ''}${s.companion ? ', companion seat' : ''}${taken ? ', taken' : ''}`}
                          onClick={() => tap(s)}
                        >
                          {s.accessible ? '♿' : s.number}
                        </button>
                      );
                    })}
                  </div>
                  <span className="hall__rowlabel" aria-hidden="true">{line.label}</span>
                </div>
              ),
            )}
            {map.show.screen.position === 'bottom' && screenEl}
          </div>
        </div>

        <div className="hall__foot">
          <ul className="hall__legend" aria-label="Legend">
            <li data-state="available">Available</li>
            <li data-state="selected">Selected</li>
            <li data-state="taken">Taken</li>
            <li data-state="accessible">Wheelchair</li>
          </ul>
          {map.show.screen.notes && (
            <GlassPopover>
              <GlassPopoverTrigger className="hall__info">♿ Accessibility</GlassPopoverTrigger>
              <GlassPopoverContent over="edge" side="top">
                <GlassPopoverTitle>Wheelchair spaces</GlassPopoverTitle>
                <GlassPopoverDescription>{map.show.screen.notes}</GlassPopoverDescription>
              </GlassPopoverContent>
            </GlassPopover>
          )}
        </div>
      </section>

      <div className="seats__bar" role="region" aria-label="Your selection">
        {held ? (
          <HeldPanel
            held={held}
            busy={busy}
            onRelease={release}
            onExpired={() => {
              setHeld(null);
              setSelected([]);
              setSlideKey((k) => k + 1);
              toast('Your hold expired', { description: 'The seats went back on sale.' });
              void refresh();
            }}
          />
        ) : (
          <div className="seats__summary">
            <div>
              <p className="seats__picked">
                {picked.length ? picked.map(seatLabel).join(', ') : quantity ? `Pick ${quantity} seat${quantity === 1 ? '' : 's'}` : 'No seats yet'}
                {quantity !== null && picked.length > 0 && <span> · {picked.length} of {quantity}</span>}
              </p>
              <p className="seats__price">
                {picked.length > 0 ? <>{rupees(subtotal)} + {rupees(fee)} fee = </> : 'Total '}
                <strong><GlassCounter value={(subtotal + fee) / 100} locales="en-IN" format={rupeesFormat} follow /></strong>
              </p>
            </div>
            <GlassSlideToConfirm
              key={slideKey}
              className="seats__slide"
              disabled={!complete || !booking}
              onConfirm={holdSeats}
              pendingLabel="Holding your seats"
              successLabel="Held"
              errorLabel={slideError}
              fillClassName="bg-[#2f8a3a] text-white"
              hint={complete && booking}
            >
              {!booking ? 'Booking opens soon' : complete ? `Slide to hold ${seatWord(quantity!)}` : quantity ? `Pick ${quantity} first` : 'Choose seats first'}
            </GlassSlideToConfirm>
          </div>
        )}
      </div>

      <GlassDialog controller={qtyDialog} onOpenChange={(open, details) => { if (!open && details.returnValue === 'ok') chooseQuantity(draftRef.current); }}>
        <GlassDialogContent className="qty-glass">
          <GlassDialogTitle>How many seats?</GlassDialogTitle>
          <GlassDialogDescription>
            {map.categories.map((c) => `${c.name} ${rupees(c.minPricePaise)}`).join(' · ')}
          </GlassDialogDescription>
          {narrow ? (
            <div className="qty-glass__step">
              <GlassButtonGroup material="clear" aria-label="Number of seats">
                <GlassButtonGroupItem aria-label="One fewer seat" disabled={draftQty <= 1} onClick={() => setDraftQty((q) => Math.max(1, q - 1))}>−</GlassButtonGroupItem>
              </GlassButtonGroup>
              <p className="qty-glass__count" aria-live="polite">
                <GlassCounter value={draftQty} follow /> <span>{draftQty === 1 ? 'seat' : 'seats'}</span>
              </p>
              <GlassButtonGroup material="clear" aria-label="Number of seats">
                <GlassButtonGroupItem aria-label="One more seat" disabled={draftQty >= map.maxSeatsPerBooking} onClick={() => setDraftQty((q) => Math.min(map.maxSeatsPerBooking, q + 1))}>+</GlassButtonGroupItem>
              </GlassButtonGroup>
            </div>
          ) : (
          <p className="qty-glass__count" aria-hidden="true">
            <GlassCounter value={draftQty} follow /> <span>{draftQty === 1 ? 'seat' : 'seats'}</span>
          </p>
          )}
          {!narrow && <GlassTabs
            aria-label="Number of seats"
            size={narrow ? 'sm' : 'md'}
            value={String(draftQty)}
            onValueChange={(v) => setDraftQty(Number(v))}
            options={Array.from({ length: map.maxSeatsPerBooking }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
            className="qty-glass__tabs"
          />}
          <GlassDialogFooter>
            <GlassDialogClose>Not now</GlassDialogClose>
            <GlassDialogClose variant="solid" value="ok">Select {seatWord(draftQty)}</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      <SignIn controller={signIn} />
    </article>
  );
}

/** The 8-minute hold: what is held, the total, and a live countdown. Payment comes next. */
function HeldPanel({ held, busy, onRelease, onExpired }: { held: HeldBooking; busy: boolean; onRelease: () => void; onExpired: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, new Date(held.expiresAt).getTime() - Date.now()));
  useEffect(() => {
    const t = setInterval(() => {
      const ms = Math.max(0, new Date(held.expiresAt).getTime() - Date.now());
      setLeft(ms);
      if (ms === 0) { clearInterval(t); onExpired(); }
    }, 1000);
    return () => clearInterval(t);
  }, [held.expiresAt, onExpired]);
  const mm = String(Math.floor(left / 60_000)).padStart(1, '0');
  const ss = String(Math.floor((left % 60_000) / 1000)).padStart(2, '0');
  return (
    <div className="seats__summary seats__summary--held">
      <div>
        <p className="seats__picked">Held for you: {held.seats.map((s) => `${s.row}${s.number}`).join(', ')}</p>
        <p className="seats__price">
          Total <strong>{rupees(held.amount.totalPaise)}</strong> · Payment opens in the next release
        </p>
      </div>
      <p className="seats__timer" aria-label={`${mm} minutes ${ss} seconds left on your hold`}><span>{mm}:{ss}</span> left</p>
      <GlassButton disabled={busy} onClick={onRelease}>Release seats</GlassButton>
    </div>
  );
}
