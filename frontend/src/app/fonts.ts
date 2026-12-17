import localFont from 'next/font/local';

// Lexend, variable 100 to 900, Latin subset (SIL OFL 1.1), self-hosted.
export const lexend = localFont({
  src: [{ path: '../fonts/lexend-latin.woff2', weight: '100 900', style: 'normal' }],
  variable: '--font-lexend',
  display: 'swap',
});
