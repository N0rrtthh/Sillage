# Technical decisions

## Local-first, with sync optional

The data is small (hundreds of fragrances, thousands of wears) and personal, and the app is most useful when you're standing at a shelf. So IndexedDB (Dexie) is the source of truth for the UI, and every screen reads it through `useLiveQuery`. The network is never in the way: a write is saved locally, marked `dirty`, and the sync manager picks it up later. A build without Supabase variables is a complete app. The Supabase client is loaded by dynamic import, and local-only builds leave it out of the precache.

## Data model

- **Fragrance** is the scent. **Holding** is one bottle, decant or sample: acquired and released dates, how, price. **Wear** is one day worn. **Relation** links two fragrances.
- Status isn't stored, it's derived: _collection_ if any holding is open, _previously owned_ if all holdings are closed, _wishlist_ if flagged, otherwise untracked. Ownership history therefore can't disagree with status.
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
- **Size and quality.** Images are decoded to at most 1200 px, cut out, cropped to the bottle and saved as **lossless** WebP with libwebp compiled to WebAssembly (`@jsquash/webp`, so Safari, which can't encode WebP, gets the same file). Lossless means no quality is traded for space; it's still far smaller than PNG. Measured: Fragrantica shots 54–87 KB, phone-sized busy photos 70–490 KB. A file over the bucket's 3 MB limit is scaled down in 15% steps rather than compressed lossily.
- **Backups** carry photos as base64. Older backups without photos still import.

## Background removal

On the device, with no server: a cut-out service would need an account and would see the user's photos. Two methods, chosen automatically:

**Plain backdrop** (product shots):

1. Take the most common colour around the image border (in coarse colour buckets) as the backdrop, and measure how much of the border agrees with it.
2. Flood-fill from every border pixel that matches it, using a perceptual colour distance (redmean) with a tolerance. A per-step limit stops the fill from leaking across soft gradients into the bottle.
3. On the edge, alpha comes from where each pixel sits between the backdrop and the nearest bottle pixel, and the backdrop colour is un-blended out of it, so there's no white halo.

It's used when at least 60% of the border agrees on one colour and between 5% and 92% of the image is removed.

**Smart**, for everything else: U²-NetP, a 4.6 MB salient-object network (Apache 2.0), run with ONNX Runtime Web on one WebAssembly thread (more threads need cross-origin isolation, which GitHub Pages can't turn on). Its 320×320 map is stretched, scaled up, its edge tightened with a smoothstep, and specks under a tenth of the largest piece are dropped.

Why this pairing, from a comparison on 7 Fragrantica shots and 6 real-world photos (Wikimedia Commons) of U²-NetP (4.6 MB), silueta (44 MB) and IS-Net general (179 MB): every network lost the body of the black Black Opium bottle on white and kept only its label, which the backdrop fill gets exactly right. On busy photos U²-NetP did best of the three (it dropped a box, a plinth and a room that the bigger ones kept), at a fraction of the size and time. Its weak spot is a chrome cap against the top edge, hence the "bring back" brush. Trying to shrink silueta with dynamic quantisation didn't work (its layers are all convolutions, which that method skips), and its run time would be 20–30 s on a phone.

The runtime (15 MB, about 4 MB compressed) and model aren't precached: they're cached by the service worker the first time a photo needs them, so most visitors never download them and after the first use they work offline. Measured: about 4.5 s in desktop Chrome and 10.6 s on the Android emulator for the first photo, model load included.

In the editor, taps remove the similar-coloured region around them (both methods), and a drag in "bring back" mode restores a soft-edged brush stroke. Undo takes back a whole stroke. Saving uses the current settings, not the debounced preview.

## Fragrance catalogue

- **One source: your perfume database.** Open Beauty Facts and Fragella were removed at your request. A Fragella key saved by an earlier version is erased at startup.
- **Suggestions** search after 350 ms of typing and at least 3 letters, with results cached per session. Every word must match the name or the house; ties keep the database's order (most voted first). Picking one fills only empty fields, so it never overwrites what the user typed. The photo for a picked suggestion is fetched and processed in the background; a late result for an earlier pick is ignored.
- **"Find photos for my shelf"** searches one fragrance every 0.25 s (it's your own database). It only uses a photo when name and house match closely (`bestPhotoMatch`) and can be stopped.
- **Fetching images.** On the web the browser enforces CORS. Fragrantica's image host sends no CORS header, so its pictures go through `photo-proxy`, an Edge Function on your project that relays only that host (https only, no credentials or ports in the URL, redirects re-checked, images only, 15 MB cap). A pasted link from another site that doesn't allow CORS can't be read; the app says so and suggests saving the picture. In the Android app, images are fetched through Capacitor's native HTTP, which has no CORS restriction. Responses must be an image and at most 15 MB.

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
- Photos: background removal is unit-tested on synthetic images: a white backdrop, a shadow gradient, a pale bottle with a white label, a busy image, tolerance, tap-only seeds, soft edges without a halo, and an already transparent PNG. The smart remover's pure steps (network input, mask clean-up), the method choice, brush and taps are unit-tested; the network itself runs in e2e on a real photo (`e2e/fixtures/perfume-glass-bottle.jpg`, CC BY-SA 4.0) and must leave transparent corners and an opaque bottle. The photo relay's handler is unit-tested (allowed hosts, redirects, sizes, preflight). The storage bucket and its policies are tested on real PostgreSQL through a `storage` schema stub that mirrors Supabase's. In e2e, the perfume database and relay are mocked at a fake host (`e2e/fixtures.ts`, used by every test), and a direct read of a Fragrantica picture is refused as the real browser would, so the tests prove the relay is used. They check the saved image is lossless WebP (`VP8L`) with transparent corners and an opaque bottle.
- A database upgrade test opens a v1 database written by the first release and checks it upgrades in place.

## Your perfume database (PerfumAPI)

- Search reads the `perfumes` table straight from Supabase's REST API, not through PerfumAPI's `/perfumes/search`. It answers without waking the Render server and works from any origin. The publishable key goes only in `apikey`; a Bearer header is sent only to PerfumAPI, with the user's session token.
- Each word must match the name or the brand (`and=(or(name.ilike…,brand.ilike…),…)`), with PostgREST's reserved characters removed from the query first. Duplicates (the same perfume scraped twice) drop out.
- PerfumAPI's `/scrape` takes only a count, not a name, so "fetch a missing perfume" uses `/scrape/url` (a Fragrantica link) or `/scrape/brand` (capped at 20). A wake-up check on `/health` decides whether to show "waking" (Render's free tier sleeps).
- Fragrantica titles ("Sauvage Dior for men") are cleaned to the name alone, notes are lowercased and de-duplicated, and the family is read from the description ("is a Amber Floral fragrance" → amber).
- On Android all PerfumAPI calls go through CapacitorHttp, so they work whatever the server's CORS list says.

## Look and feel

- Theme: `data-theme` on `<html>` overrides `prefers-color-scheme`; tokens use `light-dark()`. An inline script sets it before first paint, so a reload never flashes the wrong theme. The switch uses the View Transitions API (a circle from the tap point) where available and a short cross-fade elsewhere. `theme-color` metas and Android's status bar icons follow.
- Launch screen: inline in `index.html` so it paints before any JavaScript. It's held for at least 1.5 s on the first launch of a session (so the animation reads) and 0.45 s after that, then removed once the shelf has loaded, with a 6 s fallback.
- Motion is CSS only (no animation library): page entrance keyed by route, staggered list items, `@starting-style` for sheets, skeletons in place of "Loading…" text. `prefers-reduced-motion` turns it all off, and the functional e2e suite runs that way, so animations can't make tests flaky; `e2e/motion.spec.ts` runs with motion on.
