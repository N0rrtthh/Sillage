# Sillage

A private, offline-first journal for a fragrance collection. Record what you own, what you used to own and what you want. Log what you wear, and get a daily suggestion based on your own collection, the season, the occasion and what you haven't worn lately. When you can't decide, spin the roulette.

It's a PWA (install it from the browser on a phone or desktop) and an Android app (APK). Both work with no connection. Cloud sync between devices through Supabase is optional.

Live web version: https://n0rrtthh.github.io/Sillage/

See [docs/VISION.md](docs/VISION.md) for the product vision and [docs/DECISIONS.md](docs/DECISIONS.md) for the technical choices.

## Features

| Area                         | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Today**                    | One main suggestion and two alternatives, each with its reasons (season, occasion, rating, days since last worn). Picks stay fixed for the day. "Suggest others" skips them, and skipped picks count less in later suggestions. Below: gathering dust (owned but not worn in a while) and wishlist items that match your taste.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Shelf**                    | Collection, Wishlist, Past (previously owned) and All tabs. Search ignores accents and matches name, house and notes. Filter by family, season, occasion and format, and sort seven ways. Filters live in the URL, so back and forward work.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Fragrance detail**         | Stats, notes pyramid, tags, personal notes and rating. Ownership history covers each bottle, decant or sample: when and how you got it, the price, and when and why it left (used up, sold, swapped, gifted). A bottle can be reopened. Relations (flanker, dupe, similar, layers with) appear from both sides. Wear history. Delete has an undo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Roulette**                 | A weighted spin over the collection. Filters: season, "not worn in the last N days", format and occasion. A temperature control sets how much scores matter. The odds are listed, and the animation follows reduced-motion settings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Journal**                  | Every wear grouped by month, with 30-day stats. Log, edit and delete wears, with undo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Settings**                 | Account (sign in, sign up, emailed link, password reset, new password, sign out); sync status, Sync now, Full resync and rows the server rejected; appearance (system, light, dark); hemisphere; perfume database (find missing photos); JSON export and import; erase this device.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Name suggestions**         | Type a few letters of a name in Add a fragrance and Sillage suggests matching perfumes from [your perfume database](#your-perfume-database-perfumapi), with thumbnails and notes ("sospiro" → Vibrato). Picking one fills the name and house, plus concentration, family, year and notes, without overwriting what you typed. Fragrances already on your shelf are shown first, so you don't add one twice.                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Photos**                   | A photo for each fragrance. Picking a suggestion fetches its photo automatically, like subtitles in VLC. You can also search your perfume database from the detail page, choose your own picture or paste a picture's link. **The background is removed automatically on the device**, so only the bottle remains, on a transparent background: an exact backdrop fill for product shots, and an on-device AI model (U²-NetP) for any other photo, in a hand or on a shelf. Tap leftover background to remove it, or drag over a part that went missing to bring it back. Photos are stored as **lossless WebP**: smaller than PNG, with no quality lost. "Find photos for my shelf" in Settings fills in every missing photo. Photos are kept on the device, included in backups and synced through Supabase Storage. |
| **Your perfume database**    | If you run [PerfumAPI](#your-perfume-database-perfumapi), suggestions look in its `perfumes` table first (notes, family, year, rating and a Fragrantica photo). When a perfume isn't there, **Fetch it from Fragrantica** asks your server to add it, from its Fragrantica link or a few of a house's perfumes. The sheet shows each stage while the server wakes up (about a minute on Render's free tier) and fetches.                                                                                                                                                                                                                                                                                                                                                                                               |
| **Any perfume gets a photo** | The Add form has a photo slot. Pick a suggestion and its photo is fetched, or add your own from a file or a link, before the fragrance is even saved. Perfumes that no catalogue knows are covered.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Look and feel**            | Animated launch screen, light and dark themes (follow the device or pick one; the quick toggle reveals the new theme in a circle from where you tapped), screens and lists that animate in, skeleton placeholders while loading, sheets that slide. All of it respects reduced-motion settings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Offline**                  | All data lives in IndexedDB first. A service worker precaches the app, so it starts with no network. Storage persistence is requested.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Sync**                     | Optional. Each device keeps working offline and syncs in the background when online, with last-writer-wins on conflicts. Details are in DECISIONS.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## Requirements

- Node.js 20.19+ or 22.12+ (developed on Node 24)
- For end-to-end tests: Google Chrome installed (Playwright uses `channel: 'chrome'`)
- For the Android app: Android Studio (it provides the Android SDK and the JDK 21 the build needs). See [Android app](#android-app).
- For database tests: PostgreSQL 17 binaries (`initdb`, `pg_ctl`, `psql`) on `PATH`, or `PG_BIN` set to their folder. Docker isn't needed.

## Run it

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:5173. With no environment variables the app runs local-only: everything works and data stays on the device.

Production build and preview:

```powershell
npm run build
```

```powershell
npm run preview
```

## Tests

| Command                              | What it runs                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                           | Unit tests (Vitest, jsdom with fake-indexeddb): domain logic, recommendations, roulette, validation, the repository and photos, the smart remover's input and output steps, the photo relay, database upgrades, the sync engine and scheduler, background removal, catalogue parsing                                                                                                                                                              |
| `npm run test:db`                    | Creates a throwaway PostgreSQL cluster on port 54329, applies a stub of Supabase's `auth` schema and the real migration, then tests RLS, tenancy, constraints, the last-writer-wins trigger, photo storage policies and full two-device sync, photos included                                                                                                                                                                                     |
| `npm run test:e2e`                   | Playwright on a local-only production build (`vite preview`; the Supabase variables are blanked so `.env.local` can't make tests talk to your project), desktop and Pixel 7 viewports, with reduced motion except in `e2e/motion.spec.ts`. Fails on any console error. Includes an offline reload through the service worker, a horizontal-overflow check, name suggestions and photos against mocked catalogues, the launch screen and the theme |
| `npm run test:e2e:pages`             | The same tests on a build served under `/Sillage/`, as on GitHub Pages                                                                                                                                                                                                                                                                                                                                                                            |
| `npm run typecheck` / `npm run lint` | TypeScript (strict) and ESLint                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run test:all`                   | All of the above                                                                                                                                                                                                                                                                                                                                                                                                                                  |

```powershell
$env:PG_BIN = "C:\Program Files\PostgreSQL\17\bin"; npm run test:db
```

## Turn on cloud sync (Supabase)

You only need this to sync between devices.

1. **Create a project** at https://supabase.com/dashboard.
2. **Apply the schema.** Open SQL Editor and run each file in `supabase/migrations/` in order: `20261215000000_init.sql` (tables, RLS, sync trigger), then `20261216000000_photos.sql` (photo columns, plus the private `photos` storage bucket and its per-user policies). Or use the CLI:
   ```powershell
   npx supabase link --project-ref <your-project-ref>
   ```
   ```powershell
   npx supabase db push
   ```
3. **Configure auth** (Authentication → URL Configuration):
   - Site URL: your deployed origin, e.g. `https://sillage.example.com`
   - Redirect URLs: add `https://sillage.example.com/settings` (on GitHub Pages: `https://n0rrtthh.github.io/Sillage/settings`) and, for local work, `http://localhost:5173/settings` and `http://localhost:4173/settings`. Confirmation, magic-link and password-reset emails return to `/settings`.
   - Under Providers → Email, keep "Confirm email" on (recommended). The app tells new users to check their inbox.
   - For real use, set up custom SMTP. Supabase's built-in sender is heavily rate-limited.
4. **Set environment variables.** Copy `.env.example` to `.env.local` and fill in:
   ```
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
   Find these under Project Settings → API. Use the **publishable** (or legacy `anon`) key, **never** `service_role`. Row-level security is what protects the data, and the publishable key is safe to ship in the bundle.
5. **Rebuild.** The variables are read at build time. For the GitHub Pages workflow and the APK workflow, add them as repository **variables** (Settings → Secrets and variables → Actions → Variables) with the same names.

When you sign in, everything already on the device is moved into your account and uploaded. Signing out syncs first, refuses to go ahead while changes are still pending (unless you choose to discard them), and then erases the device.

## Photos and background removal

Suggestions and photos come only from [your perfume database](#your-perfume-database-perfumapi). Without one, add photos by hand: on the fragrance's page (or in the Add form's photo slot), **Choose a photo** or paste a picture's link. On the website, a pasted link only works for sites that allow other sites to load their pictures. Many shops don't, and Sillage says so; save the picture and choose it instead. The Android app can load any link.

The background is removed on the device, automatically:

- **Plain backdrop** (product shots, like Fragrantica's): the backdrop colour is flood-filled from the border. This is exact, and it's what works on dark bottles that AI models tend to lose.
- **Smart**, for any other photo: a small neural network, [U²-NetP](https://github.com/xuebinqin/U-2-Net) (Apache 2.0, 4.6 MB), finds the bottle, run with [ONNX Runtime Web](https://onnxruntime.ai). The model and its runtime (about 8 MB to download in all) are fetched the first time a photo needs them and are then cached, so they work offline from then on. Nothing is uploaded.

Sillage picks the method itself; the editor lets you switch, tap leftover background away, or drag over a part that went missing (a chrome cap, say) to bring it back.

Photos are saved as lossless WebP (libwebp as WebAssembly, the same in every browser), up to 1200 px on the long side, cropped to the bottle. A photo that would still be over the 3 MB storage limit is made smaller in size, never lossy.

## Your perfume database (PerfumAPI)

Optional, but it's where names, notes and photos come from. If you run [PerfumAPI](https://perfumeapi-sillage.onrender.com/docs) on your Supabase project, Sillage uses its `perfumes` table:

1. **Search** reads `perfumes` directly from Supabase with the publishable key (sent only as `apikey`; it's never used as a Bearer token). Every word you type must match the name or the house; the most-voted come first. The table needs a read policy for `anon` (or `authenticated`) on `select`.
2. **Fetch** goes to PerfumAPI only when a perfume is missing, and only for a signed-in user: the request carries your Supabase session token as `Authorization: Bearer`. Sillage first calls `/health` and, if it doesn't answer within 2.5 s, says it's waking the server. Then it calls `POST /scrape/url` with a Fragrantica page link, or `POST /scrape/brand` with a house and 3, 5, 10 or 20 perfumes (capped at 20 to keep runs short). PerfumAPI has no "scrape by name" endpoint, which is why it's a link or a house.

Settings:

- `VITE_PERFUME_API_URL` (optional) is the server's address. It defaults to `https://perfumeapi-sillage.onrender.com`.
- `VITE_PERFUME_DB_URL` and `VITE_PERFUME_DB_KEY` (optional) point at the project with the `perfumes` table, if it isn't the sync project. They default to `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
- **The website needs CORS on your server.** PerfumAPI currently allows only `http://localhost:5173` and `http://localhost:3000`. Add `https://n0rrtthh.github.io` (and `http://localhost:4173` for `npm run preview`) to its allowed origins, or fetching from the website fails with a message saying so. The Android app uses native HTTP, so CORS doesn't apply to it.
- **Deploy the photo relay for the website.** Fragrantica's image host doesn't let other sites read its pictures, so the website fetches them through `supabase/functions/photo-proxy`, a small Edge Function that relays pictures from that host only (it refuses any other host, non-images and files over 15 MB). Deploy it once:
  ```powershell
  npx supabase login
  ```
  ```powershell
  npx supabase functions deploy photo-proxy --no-verify-jwt --project-ref <your-project-ref>
  ```
  `--no-verify-jwt` lets the website call it without a session. Until it's deployed, the website says so when a photo can't be fetched. The Android app downloads pictures natively and doesn't need it.

Scraping is your server's business: Fragrantica's terms forbid it, so whether to run it is your call.

## Android app

The Android app is the same app wrapped with [Capacitor](https://capacitorjs.com). It runs fully offline and supports sync like the website. Back closes a sheet, then goes back. Export opens the Android share sheet.

**Build it locally** (needs Android Studio, which includes the Android SDK and the JDK 21 the build requires; set `JDK21_HOME` if your JDK 21 is elsewhere):

```powershell
npm run android:build
```

The APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. Copy it to the phone and open it (allow "install unknown apps" for your file manager), or install it with `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`. `npm run android:open` opens the project in Android Studio.

**Signed release APK.** A debug APK is signed with a key on your machine, so a debug APK built elsewhere won't install over it without uninstalling first, which erases on-device data. For APKs you'll keep updating, make a release key once and keep it safe (if it's lost, the app can't be updated in place again):

```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -keystore sillage-release.jks -alias sillage -keyalg RSA -keysize 2048 -validity 10000
```

```powershell
$env:SILLAGE_KEYSTORE_FILE = "$PWD\sillage-release.jks"; $env:SILLAGE_KEYSTORE_PASSWORD = "<your password>"; $env:SILLAGE_KEY_ALIAS = "sillage"; $env:SILLAGE_VERSION_CODE = "2"; npm run android:release
```

The output is `android/app/build/outputs/apk/release/app-release.apk`. Raise `SILLAGE_VERSION_CODE` for each release. The version name comes from `package.json`. Don't commit the `.jks` file.

**Build it on GitHub.** `.github/workflows/android.yml` builds the APK. Run it from the Actions tab (Android APK → Run workflow) and download the `sillage-apk` artifact, or push a tag such as `v1.0.1` to attach the APK to a GitHub Release. Without secrets it builds a debug APK, signed with a different throwaway key on every run. For a signed release, add the repository secrets `ANDROID_KEYSTORE_BASE64` (the output of `[Convert]::ToBase64String([IO.File]::ReadAllBytes("sillage-release.jks"))`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and, if different, `ANDROID_KEY_PASSWORD`.

**Sync in the app.** Emails (confirmation, password reset) open the website, not the app. Confirm there, then sign in with your password in the app. Emailed sign-in links are hidden in the app for that reason.

## Deploy

**GitHub Pages** (already set up): `.github/workflows/deploy.yml` typechecks, lints, runs the unit tests, builds with the `/Sillage/` base path and publishes on every push to `main`. In the repository's Settings → Pages, Source must be **GitHub Actions**. A deep link like `/Sillage/shelf` is served by `404.html` (GitHub Pages has no rewrites), so it works but reports a 404 status, which is harmless for an app. To check a Pages build locally:

```powershell
npm run test:e2e:pages
```

It's a static SPA. Any static host works if it rewrites unknown paths to `/index.html` and doesn't cache `sw.js` for long.

- **Vercel:** import the repo. The framework is detected as Vite and `vercel.json` already sets the SPA rewrite and cache headers. Add the two `VITE_SUPABASE_*` variables in Project Settings if you want sync.
- **Netlify:** build command `npm run build`, publish directory `dist`. `public/_redirects` holds the SPA rewrite. Add the variables under Site configuration → Environment.
- **Others (Cloudflare Pages, S3 + CloudFront, nginx):** serve `dist/`, rewrite `/*` to `/index.html`, and send `Cache-Control: no-cache` for `/sw.js`. Files under `/assets/*` are content-hashed and can be cached forever.

Serve it over HTTPS: service workers and installing require it, except on localhost.

## Project layout

```
src/domain/    pure logic: types, dates and seasons, search, status, recommend, roulette, validation
src/db/        Dexie schema and the repository (all writes go through it)
src/sync/      sync engine, scheduler, Supabase adapter (loaded only when configured)
src/photos/    image decoding, background removal, catalogue lookups, batch photo finder
src/native/    Android-only code (back button, share sheet, native HTTP), loaded only in the app
android/       Capacitor Android project
src/auth/      session provider and account actions
src/ui/        screens, components, styles
supabase/      SQL migrations (tables, RLS, sync trigger; photo columns and storage bucket)
tests/unit/    Vitest unit tests
tests/db/      Postgres integration tests and the auth stub
e2e/           Playwright tests
scripts/       DB test runner, Android build, Pages e2e, icon generators, screenshot capture
docs/          vision, decisions, checklist, screenshots
```
