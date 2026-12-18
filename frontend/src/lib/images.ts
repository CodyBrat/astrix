/**
 * TMDB serves one master image at fixed widths: /t/p/{w92|w154|w185|w342|w500|w780|original}/ for
 * posters and /t/p/{w300|w780|w1280|original}/ for backdrops. We store the w500 / w1280 URL and
 * derive a srcset from it, so the browser downloads only the width the card actually needs.
 */
const TMDB = /^(https:\/\/image\.tmdb\.org\/t\/p\/)[^/]+(\/.+)$/;

export function imageSet(url: string, kind: 'poster' | 'backdrop') {
  const m = url.match(TMDB);
  if (!m) return { src: url, srcSet: undefined };
  const widths = kind === 'poster' ? [185, 342, 500, 780] : [300, 780, 1280];
  return {
    src: `${m[1]}w${kind === 'poster' ? 500 : 1280}${m[2]}`,
    srcSet: widths.map((w) => `${m[1]}w${w}${m[2]} ${w}w`).join(', '),
  };
}
