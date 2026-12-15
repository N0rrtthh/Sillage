# Sillage

A private, offline-first journal for a fragrance collection. Record what you own, what you used to own and what you want. Log what you wear, and get a daily suggestion based on your own collection, the season, the occasion and what you haven't worn lately. When you can't decide, spin the roulette.

It's a PWA: install it on a phone or desktop and it works with no connection. Cloud sync between devices through Supabase is optional.

See [docs/VISION.md](docs/VISION.md) for the product vision and [docs/DECISIONS.md](docs/DECISIONS.md) for the technical choices.

## Features

| Area | What it does |
| --- | --- |
| **Today** | One main suggestion and two alternatives, each with its reasons (season, occasion, rating, days since last worn). Picks stay fixed for the day. "Suggest others" skips them, and skipped picks count less in later suggestions. Below: gathering dust (owned but not worn in a while) and wishlist items that match your taste. |
| **Shelf** | Collection, Wishlist, Past (previously owned) and All tabs. Search ignores accents and matches name, house and notes. Filter by family, season, occasion and format, and sort seven ways. Filters live in the URL, so back and forward work. |
| **Fragrance detail** | Stats, notes pyramid, tags, personal notes and rating. Ownership history covers each bottle, decant or sample: when and how you got it, the price, and when and why it left (used up, sold, swapped, gifted). A bottle can be reopened. Relations (flanker, dupe, similar, layers with) appear from both sides. Wear history. Delete has an undo. |
| **Roulette** | A weighted spin over the collection. Filters: season, "not worn in the last N days", format and occasion. A temperature control sets how much scores matter. The odds are listed, and the animation follows reduced-motion settings. |
| **Journal** | Every wear grouped by month, with 30-day stats. Log, edit and delete wears, with undo. |
| **Settings** | Account (sign in, sign up, emailed link, password reset, new password, sign out); sync status, Sync now, Full resync and rows the server rejected; hemisphere; JSON export and import; erase this device. |
| **Offline** | All data lives in IndexedDB first. A service worker precaches the app, so it starts with no network. Storage persistence is requested. |
| **Sync** | Optional. Each device keeps working offline and syncs in the background when online, with last-writer-wins on conflicts. Details are in DECISIONS. |

## Requirements

- Node.js 20.19+ or 22.12+ (developed on Node 24)
- For end-to-end tests: Google Chrome installed (Playwright uses `channel: 'chrome'`)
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

| Command | What it runs |
| --- | --- |
| `npm test` | Unit tests (Vitest, jsdom with fake-indexeddb): domain logic, recommendations, roulette, validation, the repository, the sync engine and the sync scheduler |
| `npm run test:db` | Creates a throwaway PostgreSQL cluster on port 54329, applies a stub of Supabase's `auth` schema and the real migration, then tests RLS, tenancy, constraints, the last-writer-wins trigger and full two-device sync against it |
| `npm run test:e2e` | Playwright on the production build (`vite preview`), desktop and Pixel 7 viewports. Fails on any console error. Includes an offline reload through the service worker and a horizontal-overflow check |
| `npm run typecheck` / `npm run lint` | TypeScript (strict) and ESLint |
| `npm run test:all` | All of the above |

```powershell
$env:PG_BIN = "C:\Program Files\PostgreSQL\17\bin"; npm run test:db
```

## Turn on cloud sync (Supabase)

You only need this to sync between devices.

1. **Create a project** at https://supabase.com/dashboard.
2. **Apply the schema.** Open SQL Editor, paste the contents of `supabase/migrations/20261215000000_init.sql` and run it. Or use the CLI:
   ```powershell
   npx supabase link --project-ref <your-project-ref>
   ```
   ```powershell
   npx supabase db push
   ```
3. **Configure auth** (Authentication → URL Configuration):
   - Site URL: your deployed origin, e.g. `https://sillage.example.com`
   - Redirect URLs: add `https://sillage.example.com/settings` and, for local work, `http://localhost:5173/settings` and `http://localhost:4173/settings`. Confirmation, magic-link and password-reset emails return to `/settings`.
   - Under Providers → Email, keep "Confirm email" on (recommended). The app tells new users to check their inbox.
   - For real use, set up custom SMTP. Supabase's built-in sender is heavily rate-limited.
4. **Set environment variables.** Copy `.env.example` to `.env.local` and fill in:
   ```
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
   Find these under Project Settings → API. Use the **publishable** (or legacy `anon`) key, **never** `service_role`. Row-level security is what protects the data, and the publishable key is safe to ship in the bundle.
5. **Rebuild.** The variables are read at build time.

When you sign in, everything already on the device is moved into your account and uploaded. Signing out syncs first, refuses to go ahead while changes are still pending (unless you choose to discard them), and then erases the device.

## Deploy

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
src/auth/      session provider and account actions
src/ui/        screens, components, styles
supabase/      SQL migration (tables, RLS, sync trigger)
tests/unit/    Vitest unit tests
tests/db/      Postgres integration tests and the auth stub
e2e/           Playwright tests
scripts/       DB test runner, icon generator, screenshot capture
docs/          vision, decisions, checklist, screenshots
```
