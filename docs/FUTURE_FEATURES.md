# Future features

Planned work that is researched but not built yet. Each entry says what we learned, what Astrix
already has, and what is missing.

---

## 1. Seat maps per hall

**Goal:** a BookMyShow-style seat selection screen, where every cinema, theatre, comedy room and
stadium has its own hall shape, seat classes, prices and rules.

### How BookMyShow handles "every cinema is different"

Researched on 19 Dec 2026 from a browser recording (HAR) of the BookMyShow seat flow for
*Avengers: Doomsday* at two halls, analysed with REA. Points marked *inferred* are conclusions from
the recording, not something it shows directly.

**BookMyShow does not design halls itself.** Each cinema's own box-office system owns the seat plan.
BookMyShow fetches the map for every show and draws whatever comes back.

1. **The map is fetched per show, not per hall.** Picking a showtime makes two calls:

   | Call | Returns |
   |---|---|
   | `GET /api/movies-data/seatlayout/v1/primary?eventCode=…&dateCode=…&regionCode=…&venueCode=PIPP` | The venue, the show and its **price categories** |
   | `POST services-in.bookmyshow.com/doTrans.aspx` with `strCommand=GETSEATLAYOUT`, `strVenueCode=PIPP`, `strParam1=<sessionId>` | The **seat grid**, encrypted in `strData` and decrypted in the browser |

   The grid request names only the venue and the session, never a screen layout. The grid comes from
   an older .NET transaction service, separate from the modern `/api/`. We did not decrypt it, so
   the exact text format is unknown. The field names below come from their seat-map JavaScript.

2. **Each cinema's own codes and names pass straight through.**

   | PVR ICON, Lower Parel | Miraj, Nalasopara |
   |---|---|
   | `BR` RECLINER ROWS ₹3,840, 1 to 2 tickets | `0000000001` 3D VIP ₹560 |
   | `PI` PICTURE PERFECT ₹2,440 | `0000000002` 3D PLATINUM ₹520 |
   | `MR` PRIME PLUS ROWS ₹2,270 | `0000000003` 3D GOLD ₹520 |
   | `OR` EXTRA LEGROOM ROWS ₹2,040 | `0000000004` 3D SILVER ₹500 |
   | `QR` PRIME ROWS ₹2,020 | |
   | `UR` LOUNGER ROWS ₹1,850 | |
   | `CR` CLASSIC ROWS ₹1,470 | |

   If BookMyShow defined halls, the codes would follow one scheme. *Inferred:* they mirror each
   chain's ticketing system. The response's `venueApp: "SB"` appears to name that system.

3. **Each category carries:** `priceCode`, `areaCatCode`, `priceDesc` (display name), `curPrice`,
   `availStatus`, and `categoryRange`.
   - `availStatus`: *inferred* 0 = sold out (the category button is disabled), 1 = filling fast,
     3 = available. Their labels are "Fast Filling / Sold Out / Available".
   - `categoryRange`: "1|2" means 1 or 2 tickets may be bought in that class. The page uses the
     length of the list as the limit, so recliners cap at 2 and Classic at 10.

4. **The grid is areas, then rows, then seats.** Each seat has `rowId`, `rowNumber`, `seatIndex`
   (its cell position, counting empty cells), `seatNumber` (the printed number),
   `cinemaSeatNumber`, `seatStatus`, `seatType` and `areaCode` (which links it to a category).
   - **Seat types:** Gangway, Available, Booked / Held, Other Category, Handicapped, Companion,
     Best Seat, Couple and Sofa. A sofa is several seats combined into one tappable unit
     (`isSofaSeat`, `combinedSeats`).
   - **Aisles are gangway cells.** Because a seat's cell position and its printed number are
     separate, a hall can have any shape without breaking the numbering.

5. **Settings per venue arrive with the map:**
   - `venueLegends: ";WC;"`: the hall has wheelchair seats.
   - `popUpDescription`: the notice shown when someone picks them.
   - `coupleSeats`, `showSeatNo`, `isFullLayout`.
   - A promo `message`, for example PVR's "BUNDLE OF DOOM, ONLY 2 SEATS!".

6. **Rules in the page:**
   - The quantity must be chosen before seats become selectable.
   - A seat is selectable only if it is not sold, blocked, unavailable, a gangway or booked.
   - Legend statuses: `1` available, `88` selected, `2` and `9` taken.
   - The map is drawn on a canvas (Konva) with a minimap and zoom.

*Inferred overall:* chains such as PVR INOX, Cinépolis and Miraj run their own box-office software,
which also sells at the counter and on their own apps. It holds each screen's real seat plan,
prices and live availability. BookMyShow connects to each chain's system, fetches the layout per
show, and reserves the seat in that system when you book.

District has not been analysed yet. Record its seat flow the same way to compare.

### Two ways to support "every hall is different"

| | Aggregator (BookMyShow) | Astrix owns the halls |
|---|---|---|
| Who defines the layout | The cinema's ticketing system | Astrix, through a hall designer each venue fills in once per screen |
| Seat availability | Fetched live from the cinema | Our own Postgres holds and bookings (already built) |
| Needs | A partnership and API access per chain | Nothing external |
| Fits | Selling PVR or INOX tickets | Independent cinemas, theatres, comedy rooms, stadiums |

**Decision (19 Dec 2026):** Astrix designs its own seating plans. Every venue's screens are defined
in Astrix, and availability comes from our own holds and bookings. Integrating with chains'
ticketing systems is out of scope for now.

**Plan:** own the halls now, and leave a door open for chains later. Give each venue one "layout
source" setting, either Astrix or an external system. Both return the same map shape, so the seat
map screen never knows the difference.

### What Astrix already has

- Each venue has its own screens, and each screen is created from its own layout: rows with seat
  counts, aisle positions (`aisleAfter`), an offset and a section. That becomes the screen's own
  `seats` rows (section, row label, seat number, seat type, x/y grid position).
- Each show stores its own price per seat type in `show_seats`.
- Seat states (available, held, booked, blocked), 8-minute holds, and race-safe booking.

### Build order

1. **Schema** *(done: migration `003_seat_plan.sql`)*: categories per screen (code, name, order, ticket limit), seat attributes
   (wheelchair, companion, group), screen settings (screen position, notes), plus a migration
   that turns today's seat types into categories so existing screens keep working.
2. **Map API** *(done: `GET /v1/shows/:id/seats` now returns screen settings, `grid`, `rows`, `sections`, `categories` with live availability, and seat flags)*: one endpoint returning a show's full map in the shared format, with live seat states
   and availability per category.
3. **Seat map screen** *(done: `/shows/[id]`: quantity first, the hall's own grid filling the screen, rules applied, phone OTP sign-in and the real 8-minute hold through the site's server; simulated seats when no backend is configured)*: quantity, then category, then seats, then the existing hold and booking API.
4. **Hall designer:** a screen for drawing a layout once, replacing hand-written seed layouts.

### What is missing

1. **Named categories per screen:** a code, a display name ("RECLINER ROWS") and an order, instead
   of bare seat-type keys.
2. **Ticket limits per category**, for example a maximum of 2 recliners per booking.
3. **Seat attributes:** wheelchair, companion, and couple or sofa groups that must be booked together.
4. **Screen settings:** where the screen sits, a legend, an accessibility notice and a promo message.
5. **Availability per category** on each showtime: filling fast or sold out per class.
6. **One map format** shared by the API and the frontend: areas, then rows, then cells, where a cell
   is a seat, a gangway or a group, carrying its grid position and printed number separately.
7. **A hall designer** for venues to draw a screen once.
8. **The seat map screen:** pick the quantity, then the category, then seats on a zoomable grid,
   showing sold, held and blocked states, and hold the seats through the existing booking API.
9. **Optional later:** a "layout source" per venue, so a chain's own ticketing system can supply
   layouts and availability.
