import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // TMDB artwork through the site's own origin. The Liquid Glass engine re-reads what sits behind a
  // glass surface to bend it, which a cross-origin image only allows with CORS headers, and TMDB's
  // CDN sends none: same-origin, posters bend through the glass and the console stays clean.
  async rewrites() {
    return [{ source: '/tmdb/:path*', destination: 'https://image.tmdb.org/t/p/:path*' }];
  },
};

export default nextConfig;
