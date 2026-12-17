/** Formatting shared by server and client. Everything is shown in the city's time zone (IST for now). */

export const TZ = 'Asia/Kolkata';

/** ₹ from integer paise, no decimals when whole. */
export function rupees(paise: number): string {
  const r = paise / 100;
  return `₹${Number.isInteger(r) ? r.toLocaleString('en-IN') : r.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
}

export function timeOf(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(new Date(iso))
    .replace(' am', '\u00a0am')
    .replace(' pm', '\u00a0pm');
}

/** YYYY-MM-DD of a date in the city's zone. */
export function localDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** "Today", "Tomorrow" or "Fri 19 Dec", relative to `now`. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = localDate(new Date(iso));
  if (d === localDate(now)) return 'Today';
  if (d === localDate(new Date(now.getTime() + 86_400_000))) return 'Tomorrow';
  return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
}

export function longDay(date: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(`${date}T12:00:00+05:30`),
  );
}

export function duration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h}\u00a0h ${m}\u00a0min` : `${h}\u00a0h`) : `${m}\u00a0min`;
}

export const KIND_LABEL: Record<string, string> = {
  movie: 'Film',
  concert: 'Gig',
  play: 'Play',
  sport: 'Match',
  comedy: 'Stand-up',
  other: 'Event',
};
