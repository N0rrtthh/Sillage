# Technical decisions

## Local-first, with sync optional

The data is small (hundreds of fragrances, thousands of wears) and personal, and the app is most useful when you're standing at a shelf. So IndexedDB (Dexie) is the source of truth for the UI, and every screen reads it through `useLiveQuery`. The network is never in the way: a write is saved locally, marked `dirty`, and the sync manager picks it up later. A build without Supabase variables is a complete app. The Supabase client is loaded by dynamic import, and local-only builds leave it out of the precache.

## Data model

- **Fragrance** is the scent. **Holding** is one bottle, decant or sample: acquired and released dates, how, price. **Wear** is one day worn. **Relation** links two fragrances.
- Status isn't stored, it's derived: *collection* if any holding is open, *previously owned* if all holdings are closed, *wishlist* if flagged, otherwise untracked. Ownership history therefore can't disagree with status.
- Deletes are soft (`deleted_at`) so they sync as tombstones and can be undone exactly. Deleting a fragrance cascades to its holdings, wears and relations; undo restores exactly that set.
- Relation ids are deterministic (SHA-256 of user, kind and canonical endpoints, formatted as a UUIDv8). Endpoint order is canonical for symmetric kinds. Two devices adding the same link offline converge on one row, and re-adding revives a deleted one.
- Import gives every row a new id, so importing the same backup twice duplicates it rather than corrupting it.

## Server schema and security

- Each table's primary key is `(user_id, id)`, with composite foreign keys `(user_id, fragrance_id)`. A row can't reference another user's fragrance even if a UUID leaked.
- RLS is on for every table. Policies are `user_id = auth.uid()` for select, insert, update and delete. `anon` has no grants.
- A `before insert or update` trigger (`sync_before_write`):
  - keeps `id`, `user_id` and `created_at` immutable;
  - clamps `updated_at` to at most now + 5 minutes, so one bad clock can't win every future conflict;
  - silently skips updates older than the stored row (last-writer-wins on the server, so two clients pushing at once can't regress data);
  - stamps `sync_seq` from a sequence.
- Check constraints mirror the zod validation: rating range, released dates after acquired, a released reason only together with a released date, a relation not pointing at itself, and others.

## Sync protocol

1. **Push** dirty rows in parent-first order: fragrances, holdings, wears, relations. If a batch is rejected, it's retried row by row so one bad row doesn't block the rest. A rejected row keeps `dirty` and gets `sync_error`, which Settings shows.
2. A row is marked clean only if its `updated_at` hasn't changed since the push began, so an edit made during the sync isn't lost.
3. **Pull** each table with `sync_seq > cursor`, merging last-writer-wins on `updated_at`. A local dirty row that is newer is kept.
4. **Scheduler:** debounced after local writes, runs when back online or when the tab becomes visible, one sync at a time with at most one queued. Network errors show "offline" and retry later; an auth error asks you to sign in again.

**Known trade-off:** sequence values are assigned when a statement runs, not when it commits. A long transaction that commits after a later one could, in theory, be skipped by a cursor. Writes here are single-row upserts from one user's devices, so the window is very small. "Full resync" in Settings resets the cursors and repairs it.

## Recommendations

`scoreFragrance` adds up readable terms and keeps the reason for each one, so every suggestion can explain itself. The terms are: season match, occasion match, rating, days since last worn (capped), wears in the last 30 days (a penalty), and suggestion fatigue (a penalty for being shown or skipped recently). Today's picks are chosen greedily with a family-diversity penalty, so the three aren't all woody. Picks are stored per day and occasion so they don't change on reload. "Suggest others" logs them as skipped and leaves them out for the rest of the day, until everything has been skipped. The suggestion log is kept on the device only and pruned after 30 days. It's behavioural data that other devices don't need.

The roulette takes softmax odds over those scores with a user-set temperature, a seeded RNG for tests, and hard filters for recency, format and season.

## Front end

- React 19, react-router 7, plain CSS with design tokens and `light-dark()`. No component library: the app is small and the custom look matters more.
- Typography: Cormorant Garamond for display and Manrope for UI and **numbers**. The Cormorant build bundled here only has old-style figures, which looked broken in stats and dates.
- Bottles are generated SVG: shape from concentration, colour from family. There are no photos to host, and the shelf still looks like a shelf.
- Sheets use the native `<dialog>`, which gives focus trapping, Escape and inert background for free.
- Mobile uses a bottom nav with safe-area insets; from 900px there's a sidebar. Touch targets are at least 44px.

## Testing strategy

- Domain logic and the repository are unit-tested with fake-indexeddb.
- The migration is tested against **real PostgreSQL** with RLS on, through an `auth.uid()` stub that reads `request.jwt.claims` the way Supabase does. Two simulated devices sync through it. A mutation test confirmed that turning off the conflict guard makes tests fail.
- End to end, the production bundle runs in real Chrome at desktop and phone sizes. Every test fails on any console error.
