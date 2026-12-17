# Astrix web: design record

> **Update, 17 Dec 2026 (later): the hero is now a real-time three.js cinema** (`src/components/theatre/`).
> Scrolling walks you from the projection booth down the aisle into seat E7, then cranes up over the room.
> The idea (scroll = walking through the venue, ending on an overhead plan) came from studying a
> pre-rendered arena site; ours is rendered live and procedural, about 485 KB for the whole page.
> It carries no live data by design.
>
> **Update, 17 Dec 2026: the ThreeUI hero was removed at the owner's request (page weight).**
> The home page now opens directly on "Now showing", whose heading is the page `<h1>`, and the
> dock is always visible. The palette, type and motion below were sampled from that hero and are
> kept. Sections below that describe the hero, its iframe or the butterfly are history.

## Brief

- **Subject:** Astrix, a ticketing platform for films, gigs, matches, plays and stand-up (India first, Mumbai live, Bengaluru next).
- **Audience:** people deciding what to do tonight or this weekend; secondarily venue partners and investors judging the product.
- **Job of the site:** get a visitor from "what's on" to "this exact seat is mine" with no surprises, and make the difference from incumbent apps felt before they book.
- **Given:** the ThreeUI `SylvaHero` (Living Green) hero, exact source revision `05f359ce157a`, configured Lexend 300 / #fff / 63 / 16.5 / -0.006em. Backend API (`/v1`) with real catalog, seat maps and holds.
- **Constraint from the brief:** the hero's world is a moss root, ferns, pollen and a butterfly. It was written for a rewilding studio. Our job is to make that world mean something for ticketing, not to paste ticketing copy onto a forest.

### Assumptions (placeholder: true)
- Card photographs in the hero are the ThreeUI package images (MIT). The "Now showing" card pairs a misty-grove photo with a film title; replace with a real still per title.
- Event titles come from the backend seed (fictional: The Last Monsoon, Orbit Kids, Neon Tides: Live).
- Booking fee ₹30 per seat and the 8 minute hold are the backend's configured values, not marketing numbers.
- Production URL `https://astrix.in` is a placeholder.

## Concept

Three candidates:

| | Idea | Anchor | Signature | O / F / Fe / P |
|---|---|---|---|---|
| A. Name | "Astrix" reads as asterisk: the site is the ticket with no asterisk, every price shown whole | the name, and the incumbents' fee-at-checkout habit | an asterisk that dissolves off every price on hover | 3 / 4 / 5 / 3 |
| B. The hero's own world | Live things only happen in the living world: Astrix sells the hours you spend off your phone, and while you decide, your seat waits for you the way the butterfly settles on the moss | the given scene + the product's real 8 minute hold | the butterfly settling (authored) answered by our own "held" seat that settles and counts down | 4 / 4 / 4 / 2 |
| C. Process | The site is a booking: chapters are the four states a seat moves through (free, held, paid, admitted) | how the backend actually works | each section changes the seat's state | 3 / 5 / 4 / 2 |

**Pick B, with C as its spine below the fold.** B is the only one that makes the given hero inevitable instead of decorative, and C gives it honest substance (the states are real backend states). From A we keep one detail: the logo mark is an asterisk.

```
Idea:        Tickets to the live world. Pick a seat and it settles, held for you, until you pay or let it go.
Metaphor:    the forest floor: things land, settle and wait; nothing is snatched
Signature:   hero survey pulse + butterfly landing (authored, untouched), answered below by the
             Hold section: a seat settles into "held" and a real 08:00 clock counts down while in view
Emotion:     calm certainty. The opposite of the incumbent rush (refresh, panic, payment failed)
Motion verb: settle: things wipe up from below on a clip edge and come to rest (the hero's own
             cubic-bezier(.16,1,.3,1)); nothing bounces, nothing slides in sideways
Screenshot:  the hero, "Step out into / the live world", butterfly on the moss crest
```

## Art direction

Palette (sampled from the authored hero so the page continues it):

| Role | Hex | Use |
|---|---|---|
| ground | `#4a4d44` | hero and dark sections (the moss field) |
| ground-deep | `#383b34` | page background, footer |
| ink | `#ffffff` | text on ground |
| ink-soft | `rgba(255,255,255,.72)` | secondary text on ground (AA on #4a4d44) |
| paper | `#f2f3ef` | the hero's card paper; light sections and the ticket surfaces |
| paper-ink | `#23261f` | text on paper |
| paper-muted | `#5f645a` | labels on paper (AA; the authored #7c8177 fails at small sizes) |
| held | `#c9de7e` | one accent, only for a held seat and the countdown (the butterfly's chartreuse) |
| curtain | `#2b2e27` | page transition panel |

Type: Lexend only (the hero's own face, self-hosted from the ThreeUI package, variable 100 to 900). Display 200/300 with negative tracking; UI 400/500 uppercase at 11 to 13 px with positive tracking (the hero dock's voice); body 300 at 17 to 18 px.

Grid: 12 columns, gutter clamp(16px, 2.6vw, 40px). Vertical lines at col 1, col 5, col 9 (they echo the hero's three faint column guides at 405/748/1091 of 1600).

Shape: one radius rule: large surfaces `46u`-like (clamp 28px to 46px), chips and buttons fully round. Paper surfaces always rounded, ground never.

Motion: ease `expo.out` (≈ the hero's ease-out) for entrances; `expo.inOut` for the curtain. Reveals are clip wipes from the bottom (`data-reveal="clip"`) and masked line splits. Hover on primary targets: paper floods up from the bottom edge (clip-path) and text inverts. Utility links: underline.

## Composition plan

```
[ HERO: SylvaHero, Astrix variant, full viewport iframe ]               poster / scene
-------------------------------------------------------------------------
#now   NOW SHOWING IN MUMBAI                                            index list
       title (t-l) ............ kind  language  next show  seats left [Book]
       title ...
-------------------------------------------------------------------------
#hold  (paper surface, rounded)                                         sticky narrative
       | seat grid, one seat settles to held |  01 Pick   ...
       | 07:59 counting                       |  02 Held  ...
       |                                      |  03 Paid  ...
       |                                      |  04 Admitted ...
-------------------------------------------------------------------------
       "The price on the seat map is the price you pay."                statement
-------------------------------------------------------------------------
#cities  Mumbai  23 shows this week   /  Bengaluru  opening next         data / facts
-------------------------------------------------------------------------
footer: giant ghost ASTRIX (echo of the hero ghost), links, colophon     finale
```
Event page: poster-type title + meta, then showtimes by day as an index (asymmetric pair: venue list left, times right). 404: "Row Z, seat 404" in the same paper ticket.

## Genericness test

- Would a generic model land on a forest hero for ticketing? No; it was given. A generic model would then ignore it and write "Book tickets now" over it. Changed: the hero copy, stats and cards now carry the hold concept and real product facts, and the Hold section answers the butterfly.
- Three equal feature cards for "why us"? Replaced by the Hold sequence (a real ordered process, so the numerals are earned) and a single statement.
- Eyebrow over every heading? Only the index and the hold carry a label, because the label is information (city, state).

## Idle state

Hero: always alive (wind, pollen, butterfly). Below the fold: the Hold clock counts down in real seconds while the section is visible and the held seat breathes; paused off screen and off under reduced motion.

## Engineering notes

- Hero is the registered ThreeUI source served byte-exact at `/landing-pages/inner-green-3d.html`; the Astrix variant is derived at build time as a `srcDoc` (the same mechanism ThreeUI uses for its own Sakura/Maple/Sequoia variants), with a postMessage bridge so its controls navigate the parent app.
- The hero lives in an iframe by design, so the parent document carries the page's `<h1>`.
