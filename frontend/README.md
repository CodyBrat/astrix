# Astrix frontend

The Astrix website: Next.js 16 (App Router, Cache Components), GSAP and Lenis for motion, and a
three.js cinema in the hero.

## Run it locally

```bash
cp .env.example .env.local   # then fill in TMDB_API_KEY
npm install
npm run dev                  # http://localhost:3000
```

## Where the data comes from

| `ASTRIX_API_URL` | Data source |
|---|---|
| unset (standalone) | Films now playing in India come straight from TMDB, fetched on the server with `TMDB_API_KEY`. Cinemas, live events and showtimes come from the sample catalogue in `src/lib/standalone/`. Seat counts are simulated, and there is no booking. |
| set | The Astrix backend (`../backend`) supplies everything, including real seat availability. |

Every page reads data through the four functions in `src/lib/api.ts`, which pick the source.
Listings refresh every minute and TMDB results every few hours.

## Deploy to Vercel

1. Import the GitHub repository in Vercel, and set **Root Directory** to `frontend`. The framework
   (Next.js) and Node 24 are detected automatically.
2. Under **Environment Variables**, add `TMDB_API_KEY` for Production and Preview. Do not add a
   `NEXT_PUBLIC_` prefix: the key is read on the server and must never reach the browser.
3. Leave `ASTRIX_API_URL` unset until the backend is hosted. `SITE_URL` is optional; canonical
   links and the sitemap use the Vercel production address until a custom domain is set.
4. Deploy. Pushes to the production branch redeploy, and other branches get preview URLs.

To use a custom domain (for example a runs-on.dev name), add it under **Settings > Domains** and
point a CNAME at the target Vercel shows. Then set `SITE_URL` to it and redeploy.

TMDB's terms require the attribution in the site footer. The free TMDB key is for non-commercial use.
