/**
 * TMDB serves one master image at fixed widths: /t/p/{w92|w154|w185|w342|w500|w780|original}/ for
 * posters and /t/p/{w300|w780|w1280|original}/ for backdrops. We store the w500 / w1280 URL and
 * derive a srcset from it, so the browser downloads only the width the card actually needs.
 */
const TMDB = /^https:\/\/image\.tmdb\.org\/t\/p\/[^/]+(\/.+)$/;
/** Same-origin path for TMDB images (see the rewrite in next.config.ts): the glass can bend them. */
const PROXY = '/tmdb/';

export function imageSet(url: string, kind: 'poster' | 'backdrop') {
  const m = url.match(TMDB);
  if (!m) return { src: url, srcSet: undefined };
  const file = m[1]!.slice(1);
  const widths = kind === 'poster' ? [185, 342, 500, 780] : [300, 780, 1280];
  return {
    src: `${PROXY}w${kind === 'poster' ? 500 : 1280}/${file}`,
    srcSet: widths.map((w) => `${PROXY}w${w}/${file} ${w}w`).join(', '),
  };
}
