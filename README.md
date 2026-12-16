# Sillage

A private, offline-first journal for a fragrance collection: what you own, owned and want, what you wear, a daily suggestion and a roulette for when you can't decide. It's a PWA and an Android app; both work offline, and sync through Supabase is optional.

Live: https://n0rrtthh.github.io/Sillage/

## Features

- **Today**: a suggestion and two alternatives with their reasons (season, occasion, rating, days since last worn), plus bottles gathering dust and wishlist matches.
- **Shelf**: collection, wishlist, past and all; accent-insensitive search over name, house and notes; filters and sorts kept in the URL.
- **Detail**: notes pyramid, tags, rating, ownership history per bottle, decant or sample, relations (flanker, dupe, similar, layers with) and wear history.
- **Roulette**: a weighted spin with season, "not worn lately", format and occasion filters, and listed odds.
- **Journal**: wears by month with 30-day stats.
- **Suggestions while typing**, from your perfume database (below). Picking one fills the empty fields and fetches its photo.
- **Photos**: the background is removed on the device automatically, so only the bottle remains: an exact backdrop fill for product shots, and an on-device model ([U²-NetP](https://github.com/xuebinqin/U-2-Net), 4.6 MB) for any other photo. Tap leftover background to remove it, or drag over a missing part to bring it back. Photos are stored as lossless WebP (up to 1200 px), included in backups and synced.
- **Look and feel**: launch screen, light and dark themes, motion that respects reduced-motion settings.
- **Settings**: account, sync status, theme, hemisphere, "find photos for my shelf", JSON export and import, erase this device.

## Run it

Needs Node.js 20.19+ or 22.12+.

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:5173. With no settings it runs local-only.

## Settings

Put these in `.env.local` (and, for the GitHub workflows, as repository **Variables** under Settings → Secrets and variables → Actions). They're read at build time.

| Variable                                     | What it is                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `VITE_SUPABASE_URL`                          | `https://<project-ref>.supabase.co`                                                                                |
| `VITE_SUPABASE_PUBLISHABLE_KEY`              | The publishable (or legacy `anon`) key from Project Settings → API. Never the `service_role` key.                  |
| `VITE_PERFUME_API_URL` (optional)            | Your PerfumAPI server. Defaults to `https://perfumeapi-sillage.onrender.com`.                                      |
| `VITE_PERFUME_DB_URL`, `VITE_PERFUME_DB_KEY` | Only if the `perfumes` table is in a different project from sync. They default to the two Supabase settings above. |

## Supabase (sync)

1. Apply `supabase/migrations/` in order (SQL Editor, or `npx supabase db push` after `npx supabase link`).
2. Under Authentication → URL Configuration, add `https://n0rrtthh.github.io/Sillage/settings` and `http://localhost:5173/settings` to the redirect URLs. Emails return to `/settings`.
3. Deploy the photo relay, which lets the website read Fragrantica's pictures (the Android app doesn't need it):
   ```powershell
   npx supabase functions deploy photo-proxy --no-verify-jwt --project-ref <your-project-ref>
   ```

Signing in moves what's on the device into your account. Signing out syncs first, then erases the device.

## Perfume database (PerfumAPI)

Suggestions read the `perfumes` table directly from Supabase with the publishable key; it needs a `select` policy for `anon`. When a perfume is missing, **Fetch it from Fragrantica** asks your PerfumAPI server (`POST /scrape/url` with a Fragrantica link, or `/scrape/brand`), signed in with your session token. On the website the server must allow `https://n0rrtthh.github.io` in its CORS origins; the Android app isn't affected by CORS.

Fragrantica's terms forbid scraping, so running the scraper is your call.

## Tests

| Command                  | What it runs                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------- |
| `npm test`               | Unit tests (Vitest)                                                                                       |
| `npm run test:db`        | PostgreSQL integration tests: RLS, sync trigger, storage policies. Needs PostgreSQL 17 binaries on `PATH` |
| `npm run test:e2e`       | Playwright in Chrome, desktop and phone, against a local-only build with mocked services                  |
| `npm run test:e2e:pages` | The same under `/Sillage/`, as on GitHub Pages                                                            |
| `npm run test:all`       | Typecheck, lint and all of the above except the Pages run                                                 |

## Android app

Needs Android Studio (Android SDK and JDK 21).

```powershell
npm run android:build
```

The APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. For a signed release, create a keystore with `keytool`, set `SILLAGE_KEYSTORE_FILE`, `SILLAGE_KEYSTORE_PASSWORD`, `SILLAGE_KEY_ALIAS` and `SILLAGE_VERSION_CODE`, then run `npm run android:release`. Keep the keystore safe and out of git.

On GitHub, the **Android APK** workflow builds it (Actions → Run workflow, or push a `v*` tag for a release). Add the secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS` for signed builds.

## Deploy

Every push to `main` is checked, built and published to GitHub Pages by `.github/workflows/deploy.yml` (Settings → Pages → Source: **GitHub Actions**). It warns in the run if the Supabase variables are missing.

## Credits

- U²-NetP model (Apache 2.0) and its ONNX export from rembg (MIT): see `public/models/NOTICE.txt`.
- ONNX Runtime Web (MIT) and libwebp via `@jsquash/webp` (Apache 2.0).
- The test photo in `e2e/fixtures/` is CC BY-SA 4.0: see `e2e/fixtures/ATTRIBUTION.md`.
