# Sillage — product vision

_Drafted by Claude on 2026-12-15. You hadn't written a product vision yet, so this one comes from the
review checklist in your brief (fragrance relationships, ownership history, roulette,
recommendations from the collection, rotation without repeats, offline mode, sync, Supabase
with row-level security). Edit it freely; the app follows this document._

## Who it is for

Someone who owns more fragrances than they can keep track of, from a dozen bottles to a few
hundred (full bottles, decants and samples), and who wants three things:

1. **A reliable record** of what they own, what they used to own, and how each bottle came and went.
2. **Help choosing what to wear**, based on their own collection and habits rather than generic lists.
3. **To actually wear the whole collection**, not the same four bottles on repeat.

## Core ideas

- **A fragrance is separate from a bottle.** A fragrance (for example _Terre d'Hermès EDT_) is the
  scent. A _holding_ is one physical item you had: a full bottle, a decant or a sample, with how
  and when you got it and how and when it left. A fragrance's status comes from its holdings:
  - **In collection**: at least one holding is still open.
  - **Previously owned**: it has holdings, but every one has been closed.
  - **Wishlist**: no holdings, and you flagged it.
    Ownership history is never overwritten; it builds up over time.
- **Relationships between fragrances**: _similar to_ and _layers well with_ (both work in either
  direction), plus _flanker of_, _dupe or clone of_ and _inspired by_ (these point one way and
  show their inverse on the other fragrance).
- **The wear journal** is the main source of data. Every wear is a dated entry (occasion,
  optional note and rating). Rotation, stats and recommendations all come from it.
- **Recommendations explain themselves.** Every suggestion lists its reasons ("Fits winter", "Not
  worn in 41 days", "You rated it 5"). Nothing is opaque and nothing is made up: suggestions
  only ever use the user's own data.
- **Rotation is a first-class rule.** A fragrance worn recently, or suggested recently and passed
  over, is penalised, so you don't see the same thing again tomorrow.
- **Local first.** Everything works with no account and no network. Signing in adds cloud backup
  and sync across devices; it is never required.

## Features (v1)

| Area             | What the user can do                                                                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shelf            | Add, edit and delete fragrances (house, concentration, family, note pyramid, seasons, occasions, rating, personal notes). Search by name, house, notes or personal notes. Filter by status, family, season and concentration. Sort by name, rating, most worn, last worn or recently added. |
| Holdings         | Add a holding (format, size, how acquired, date, price, where from). Close it (finished, sold, gifted, swapped, lost, with date). Reopen or edit it. See the full history as a timeline.                                                                                                    |
| Relationships    | Link two fragrances with a relationship type and an optional note. See them listed on both fragrances, with the correct inverse label.                                                                                                                                                      |
| Journal          | Log a wear (date, occasion, note, rating), and edit or delete one. See wears grouped by month with collection stats.                                                                                                                                                                        |
| Today            | Three suggestions for today, scored on season, occasion, rating, rotation and suggestion fatigue, and kept varied by family. A list of "gathering dust" bottles. Wishlist items that match your taste profile.                                                                              |
| Roulette         | A weighted random pick from your collection, with filters (occasion, season, formats, hide anything worn in the last N days). Spinning again counts as passing on that pick, which lowers its chances next time. "Wear it" logs the wear.                                                   |
| Account and sync | Sign up or sign in with email and password, or with an emailed link. Sync on demand and automatically when back online. See pending changes and the last sync time. Full resync. Sign out, which syncs first and then clears the device.                                                    |
| Data             | Export everything as JSON. Import a previous export. Choose your hemisphere, which sets the seasons.                                                                                                                                                                                        |

## Out of scope for v1

- A public fragrance database or catalogue lookup. The user enters their own fragrances; no
  third-party API offers this data with a licence that suits a personal app.
- Social features and sharing.
- Photos of bottles. This would need Supabase Storage and image handling offline, so it's a
  natural v2 feature.
