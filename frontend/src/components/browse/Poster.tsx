import { imageSet } from '@/lib/images';

/**
 * Generated poster art. The catalogue has no real key art yet, so every title gets a poster
 * composed from its own name: palette and composition are picked by a hash of the title, so a
 * film always looks the same everywhere. Replace with real artwork when `poster_url` is set.
 */

const PALETTES = [
  { a: '#1f3b36', b: '#0c1614', c: '#e8c27a', ink: '#f4efe2' }, // teal night, brass
  { a: '#5a1f24', b: '#1c0b0d', c: '#f0a86a', ink: '#fbe9dc' }, // oxblood, ember
  { a: '#2b2f5c', b: '#0e1024', c: '#9fb7ff', ink: '#eef1ff' }, // indigo, cold light
  { a: '#4f6a43', b: '#141b11', c: '#c9de7e', ink: '#f2f3ef' }, // moss, chartreuse
  { a: '#6b4a1f', b: '#1d1409', c: '#ffd27a', ink: '#fff4dd' }, // ochre, sodium lamp
  { a: '#4a2546', b: '#170b16', c: '#ff9ec7', ink: '#fbe7f1' }, // plum, neon
  { a: '#2c3a40', b: '#0b1013', c: '#ff7a4d', ink: '#f2eee9' }, // slate, signal orange
];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function Poster({
  title, label, sub, badge, landscape = false, priority = false, src, sizes,
}: {
  title: string; label: string; sub?: string; badge?: string | null; landscape?: boolean; priority?: boolean;
  /** Real key art (a TMDB poster or backdrop URL). Without it the generated poster is drawn. */
  src?: string | null;
  sizes?: string;
}) {
  if (src) {
    const img = imageSet(src, landscape ? 'backdrop' : 'poster');
    return (
      <span className="poster poster--photo">
        <img
          src={img.src}
          srcSet={img.srcSet}
          sizes={sizes ?? (landscape ? '(max-width: 767px) 90vw, 340px' : '(max-width: 767px) 45vw, 220px')}
          alt={`${title} poster`}
          width={landscape ? 1280 : 500}
          height={landscape ? 720 : 750}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding="async"
        />
        {badge && <span className="poster__badge">{badge}</span>}
      </span>
    );
  }
  const h = hash(title);
  const p = PALETTES[h % PALETTES.length]!;
  const comp = (h >>> 8) % 4;
  const W = landscape ? 320 : 200;
  const H = landscape ? 200 : 300;
  const id = `p${h.toString(36)}${landscape ? 'l' : ''}`;
  const rnd = (n: number) => ((h >>> (n * 3)) % 1000) / 1000;
  const words = title.split(' ');
  // break the title into at most three lines of similar length
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last && (last + ' ' + w).length <= (landscape ? 16 : 11)) lines[lines.length - 1] = last + ' ' + w;
    else lines.push(w);
  }
  const shown = lines.slice(0, 3);
  const size = Math.min(landscape ? 34 : 30, (landscape ? 290 : 176) / Math.max(...shown.map((l) => l.length)) * 1.75);

  return (
    <svg className="poster" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title} poster`} preserveAspectRatio="xMidYMid slice" data-priority={priority || undefined}>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor={p.a} />
          <stop offset="1" stopColor={p.b} />
        </linearGradient>
        <radialGradient id={`${id}r`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor={p.c} stopOpacity="0.9" />
          <stop offset="1" stopColor={p.c} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}g)`} />
      {comp === 0 && (
        // a low sun behind a horizon
        <>
          <circle cx={W * (0.3 + rnd(1) * 0.4)} cy={H * 0.42} r={W * 0.34} fill={`url(#${id}r)`} />
          <circle cx={W * (0.3 + rnd(1) * 0.4)} cy={H * 0.42} r={W * 0.15} fill={p.c} opacity="0.85" />
          <rect y={H * 0.5} width={W} height={H * 0.5} fill={p.b} opacity="0.88" />
        </>
      )}
      {comp === 1 && (
        // raking bands of light
        <g opacity="0.55">
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={-W} y={H * (0.08 + i * 0.13)} width={W * 3} height={H * 0.035 * (1 + (i % 2))} fill={p.c} transform={`rotate(${-18 + rnd(2) * 10} ${W / 2} ${H / 2})`} opacity={0.35 + i * 0.12} />
          ))}
        </g>
      )}
      {comp === 2 && (
        // a field of lights, like a crowd or a city
        <g fill={p.c}>
          {Array.from({ length: 70 }, (_, i) => {
            const x = ((h >>> (i % 24)) * (i + 7)) % W;
            const y = (H * 0.15 + ((i * 37 + (h % 97)) % (H * 0.5)));
            return <circle key={i} cx={x} cy={y} r={0.8 + (i % 4) * 0.6} opacity={0.25 + (i % 5) * 0.14} />;
          })}
        </g>
      )}
      {comp === 3 && (
        // concentric rings, a spotlight seen from above
        <g fill="none" stroke={p.c}>
          {[0.42, 0.32, 0.22, 0.12].map((r, i) => (
            <circle key={i} cx={W * (0.62 - rnd(3) * 0.2)} cy={H * 0.36} r={W * r} strokeWidth={1 + i} opacity={0.18 + i * 0.18} />
          ))}
        </g>
      )}
      {/* legibility floor under the title */}
      <rect y={H * 0.55} width={W} height={H * 0.45} fill={p.b} opacity="0.55" />
      <text x="14" y="24" fill={p.ink} fontSize="9" fontWeight="600" letterSpacing="2.4" opacity="0.8">{label.toUpperCase()}</text>
      {badge && (
        <g>
          <rect x={W - 14 - badge.length * 6.4 - 10} y="12" width={badge.length * 6.4 + 10} height="17" rx="3" fill="none" stroke={p.ink} strokeOpacity="0.55" />
          <text x={W - 14 - 5} y="24.5" textAnchor="end" fill={p.ink} fontSize="9" fontWeight="600" opacity="0.85">{badge}</text>
        </g>
      )}
      {shown.map((l, i) => (
        <text key={i} x="14" y={H - 20 - (sub ? 16 : 0) - (shown.length - 1 - i) * size * 0.98} fill={p.ink} fontSize={size} fontWeight="300" letterSpacing={-size * 0.03}>
          {l}
        </text>
      ))}
      {sub && <text x="14" y={H - 16} fill={p.c} fontSize="9" fontWeight="600" letterSpacing="1.8">{sub.toUpperCase()}</text>}
    </svg>
  );
}
