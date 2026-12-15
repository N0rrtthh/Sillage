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
- Bottles are generated SVG (shape from concentration, colour from family) until a fragrance has a photo, so the shelf looks like a shelf from the first entry.
- Sheets use the native `<dialog>`, which gives focus trapping, Escape and inert background for free.
- Mobile uses a bottom nav with safe-area insets; from 900px there's a sidebar. Touch targets are at least 44px.

## Photos

- **Storage.** Photos live in their own Dexie table (`photos`, schema v2) as an `ArrayBuffer` plus a MIME type, not a `Blob`: buffers survive IndexedDB in every engine and in fake-indexeddb for tests. The fragrance row only carries `photo_id`, `photo_credit` and `photo_source`, so photos never slow down list queries or row sync.
- **Immutable files.** Each saved photo gets a new id. Replacing a photo changes the row (which syncs with last-writer-wins like any field) and leaves the old file to be deleted. There's no file-level conflict to resolve: whichever row wins names the file to show.
- **Sync.** Files go to a private Supabase Storage bucket `photos` at `<user_id>/<photo_id>`. Storage policies check that the first folder is `auth.uid()`, so no one can read or write another account's files. The bucket limits size (3 MB) and type (WebP, PNG, JPEG). Each sync uploads pending files **before** pushing rows, so another device never sees a row whose file isn't there yet; then it pulls rows, then downloads missing files and drops local files no row references. Deletes of uploaded files are queued and retried. A file the server refuses is counted as rejected and doesn't stop the rest.
- **Size.** Images are decoded to at most 900 px, cut out, cropped to the bottle and saved at 800 px as WebP (PNG where WebP encoding isn't supported), typically 30–150 KB.
- **Backups** carry photos as base64. Older backups without photos still import.

## Background removal

On the device, with no model download and no server: a cut-out service would need an account and would see the user's photos, and an ML model would add megabytes to an offline app.

Product photos usually have a plain backdrop, so the algorithm is:

1. Take the most common colour around the image border (in coarse colour buckets) as the backdrop, and measure how much of the border agrees with it.
2. Flood-fill from every border pixel that matches it, using a perceptual colour distance (redmean) with a tolerance. A per-step limit stops the fill from leaking across soft gradients into the bottle.
3. Taps add extra seeds, for backdrop trapped between the bottle and its cap or for a second backdrop colour.
4. On the edge, alpha comes from where each pixel sits between the backdrop and the nearest bottle pixel, and the backdrop colour is un-blended out of it, so there's no white halo.

Auto-fetched photos are only cut out when the result looks right: at least 60% of the border agrees on one colour and between 5% and 92% of the image was removed. Otherwise the photo is kept as it is. The editor shows the result on a checkerboard and lets you change the tolerance, tap to remove more, undo taps or turn removal off.

This is weaker than an ML matting model on busy backgrounds (a bottle held in a hand, a shop shelf). That's a deliberate trade-off for privacy, size and offline use.

## Fragrance catalogue

- **Fragrantica is not used.** It has no public API, its terms forbid scraping, and it actively blocks it. A scraper would be fragile and against their terms.
- **Open Beauty Facts** is the default: open data, no key, CORS-enabled, images under CC BY-SA 3.0. The credit and product link are stored with the photo and shown under it. It mixes in every cosmetic, so results are filtered to items categorised or named as perfume (uncategorised items are kept, since many real perfumes have no category yet). Product names are cleaned: the house prefix, sizes and trailing concentrations are removed, and all-lowercase names are title-cased.
- **Fragella** is optional, with the user's own API key, sent only to Fragella from the device. It adds niche houses, notes, accords, seasons and occasions. Its results come first.
- **Suggestions** search after 350 ms of typing and at least 3 letters, with results cached per session. Picking one fills only empty fields, so it never overwrites what the user typed. The photo for a picked suggestion is fetched and processed in the background; a late result for an earlier pick is ignored.
- **"Find photos for my shelf"** searches one fragrance every 6.5 seconds to stay under Open Beauty Facts' rate limit. It only uses a photo when name and house match closely (`bestPhotoMatch`) and can be stopped.
- **Fetching images.** On the web the browser enforces CORS, so a pasted link from a site that doesn't allow it can't be read; the app says so and suggests saving the picture. In the Android app, images are fetched through Capacitor's native HTTP, which has no CORS restriction. Responses must be an image and at most 15 MB.

## Android

- **Capacitor 9** wraps the same build (`SILLAGE_TARGET=android`: base `/`, no service worker since the files are already in the APK, no source maps). A `VITE_NATIVE` flag removes native code from the web bundle and web-only code (service worker registration) from the app.
- Native pieces: the hardware back button closes the top sheet, then goes back, then minimises; export writes to the cache folder and opens the share sheet; images are fetched natively.
- Edge-to-edge with the SystemBars plugin and `env(safe-area-inset-*)`, with a scrim under the status bar so scrolled content doesn't run under the clock.
- minSdk 26 (Android 8), target 37. Release builds are minified with R8, and the minified build was run on the emulator.
- The build script looks for a JDK whose version is exactly 21 (Capacitor's Gradle toolchain needs it) in `JDK21_HOME`, `JAVA_HOME` and Android Studio's bundled JBR, so a newer system Java doesn't break the build.
- Signing comes from environment variables, so no key is ever in the repository. Email links (confirm, reset) go to the website, set at build time through `VITE_PUBLIC_URL`. Deep links into the app would need a verified domain (App Links), which GitHub Pages can't serve at the root.

## GitHub Pages

The base path comes from `GITHUB_REPOSITORY` at build time. The service worker's `navigateFallback` must include the base path (`/Sillage/index.html`); with a bare `/index.html` it never activated on Pages, so the live site had no offline support until that was fixed. The fix was confirmed by a test (offline reload under `/Sillage/`) that fails with the old value. Deep links are served by a copy of `index.html` as `404.html`.

## Testing strategy

- Domain logic and the repository are unit-tested with fake-indexeddb.
- The migration is tested against **real PostgreSQL** with RLS on, through an `auth.uid()` stub that reads `request.jwt.claims` the way Supabase does. Two simulated devices sync through it. A mutation test confirmed that turning off the conflict guard makes tests fail.
- End to end, the production bundle runs in real Chrome at desktop and phone sizes. Every test fails on any console error.
- Photos: background removal is unit-tested on synthetic images: a white backdrop, a shadow gradient, a pale bottle with a white label, a busy image, tolerance, tap-only seeds, soft edges without a halo, and an already transparent PNG. Catalogue parsing is unit-tested on recorded reply shapes. The storage bucket and its policies are tested on real PostgreSQL through a `storage` schema stub that mirrors Supabase's. In e2e, the catalogues are mocked with `page.route` (JSON plus a generated PNG), so the tests are deterministic and don't depend on a third-party service. The tests check that the saved image really has transparent corners and an opaque bottle.
- A database upgrade test opens a v1 database written by the first release and checks it upgrades in place.
