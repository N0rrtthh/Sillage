# Sillage: delivery checklist (honest status)

Last updated 2026-12-16.

## Built and verified

- [x] Product vision (`docs/VISION.md`). There was no brief, so this was defined from scratch.
- [x] Domain logic: types, seasons by hemisphere, accent-insensitive search, filters, seven sorts, derived status, zod validation (future wear dates rejected), deterministic relation ids
- [x] Recommendations with reasons, family diversity, suggestion fatigue, picks fixed for the day, "Suggest others" exclusion, gathering dust, wishlist taste matches
- [x] Weighted roulette (temperature, filters, visible odds, reduced-motion support)
- [x] Local DB and repository: cascading soft delete with exact undo, ownership history (close, reopen, edit, remove), relations, guest data claimed on sign-in, export, import, erase
- [x] Supabase migration: composite tenant keys, RLS, checks, last-writer-wins trigger, clamped timestamps, sync cursor
- [x] Sync engine and scheduler: parent-first push, per-row isolation of rejected rows, edits made mid-flight kept, cursor pull, debounce, single flight, online and visibility triggers
- [x] Auth UI: sign in, sign up, emailed link, password reset, new password, sign out with pending-change protection
- [x] Every screen: Today, Shelf, Add and edit, Detail, Roulette, Journal, Settings, 404
- [x] PWA: manifest, icons including maskable, precache, offline start, SPA rewrites for Vercel and Netlify
- [x] Responsive: phone bottom nav with safe areas, desktop sidebar, no horizontal overflow (asserted in e2e), 44px touch targets
- [x] Light and dark themes
- [x] Name suggestions while typing (Open Beauty Facts, plus Fragella with your own key), filling empty fields, with already-owned matches shown first
- [x] Photos: auto-fetched with a picked suggestion, online search from the detail page, your own file, a pasted link; on-device background removal with tolerance and tap-to-remove; credit and source link; batch "Find photos for my shelf"
- [x] Photos stored on the device, in backups, and synced through a private Supabase Storage bucket with per-user policies
- [x] Android app (Capacitor 9): debug and signed release builds, app icon and splash, edge-to-edge with status bar scrim, back button, share-sheet export, native image fetching
- [x] GitHub Pages: base path, service worker fix (offline support was broken on the live site), deep links through 404.html, CI runs checks before publishing
- [x] APK workflow on GitHub Actions (debug, or signed release when secrets are set; release on tags)
- [x] README (run, test, Supabase setup, lookup, Android, deploy) and `docs/DECISIONS.md`

## Tests run

| Suite | Result |
| --- | --- |
| Unit (`npm test`) | 69 passing (incl. background removal, catalogue parsing, photo repository, database upgrade) |
| Database (`npm run test:db`, real PostgreSQL 17, RLS on) | 29 passing, including 8 for photo storage (bucket limits, per-user policies, two-device photo sync); mutation check confirmed the tests catch a broken conflict guard |
| End-to-end (`npm run test:e2e`, Chrome, desktop and Pixel 7) | 42 passing (21 tests × 2 viewports; 7 of them for suggestions and photos, against mocked catalogues). The photo tests also passed 28/28 with `--repeat-each=2` |
| End-to-end under `/Sillage/` (`npm run test:e2e:pages`) | 42 passing. A mutation check (putting back the old service worker fallback) made the offline test fail, as it did on the live site |
| Real catalogue, by hand | Baccarat Rouge 540, Bleu de Chanel and Shalimar suggested and photographed from the live Open Beauty Facts; Shalimar's background was removed automatically |
| Android debug APK on an emulator (Android 16, WebView 159) | Installed and driven through the app's WebView: suggestion → auto photo → saved and shown; back closes a sheet then goes back; export opens the share sheet; status bar inset 53 px with scrim |
| Android release APK (R8-minified, signed with a throwaway test key, since deleted) | Signature verified with `apksigner`; installed and run on the emulator: suggestions, native photo download and background removal work; no crashes in logcat |
| Typecheck, lint, Prettier | clean |
| Production build | succeeds, no chunk warnings |
| Cloud-configured build pointed at an unreachable server | Supabase chunk loads on demand; sign-in shows "Can't reach the server"; sign-up validation works; no page errors |
| Visual review | 28 screenshots (7 screens × phone and desktop × light and dark) inspected and the issues fixed: hero bottle sizing, stat cards overflowing, old-style numerals, hidden shelf tab, long hemisphere labels |

## Not verified, needs your setup

- [ ] **Against a real Supabase project.** The adapter (`src/sync/supabase.ts`) and the auth flows have never talked to a live project. The schema and sync logic are verified on real Postgres with an `auth` stub, but the hosted Auth emails, redirects and PostgREST error shapes are not. Follow the README's Supabase steps, then try: sign up, confirm by email, add a fragrance on device A, see it on device B, edit on both while offline, reconnect.
- [ ] Photo sync against real Supabase Storage. The bucket, policies and sync order are tested on PostgreSQL with a `storage` stub, but the hosted Storage API (its error shapes, upserts) is not. Apply `20261216000000_photos.sql`, then add a photo on one device and check it appears on another.
- [ ] Fragella. Without a key, only its auth and CORS behaviour was checked (it rejects missing keys and allows the `x-api-key` header from browsers). Its reply format is taken from its docs and covered by a mocked test. Its free tier terms and whether its images load in the browser weren't checked. If a Fragella photo won't load on the website, the Android app can still fetch it.
- [ ] Real phones. The Android app ran on an emulator only. The website was tested on phone sizes by emulation, not on a physical iOS or Android device. Check the install prompt and safe areas on an iPhone.
- [ ] The two GitHub Actions workflows (Pages with the new checks, Android APK) haven't run on GitHub yet. Their steps were run locally.

## Known limitations

- No account deletion in the app (delete the user in the Supabase dashboard; rows cascade).
- Background removal works for plain backdrops. On busy photos (in a hand, on a shelf) it's left off automatically; tapping can help, but it's no match for an ML model.
- Open Beauty Facts has mostly mainstream bottles and user-taken photos (boxes, angles, uneven light). Niche houses need a Fragella key or your own photo.
- On the website, a pasted picture link only works if the site allows other sites to load its images. The app explains this; the Android app has no such limit.
- Debug APKs are signed with a key per machine (or per CI run), so moving between them means uninstalling, which erases on-device data unless you export first. Use a release key for real use.
- Email links open the website, not the Android app.
- The suggestion log (fatigue data) is per device and isn't synced.
- Last-writer-wins resolves conflicts per row, not per field: two devices editing different fields of the same fragrance offline keep only the later edit.
- The sync cursor relies on sequence order. A rare out-of-order commit could skip a row until "Full resync" (see DECISIONS).
- A wrong client clock affects conflict resolution. Clamping limits the damage to 5 minutes into the future.
- Fragrantica isn't used (no API; scraping is against its terms).

## Skills and tools

- The "Impeccable" and "USLop" skills don't exist in the available catalog, so they weren't used.
- The `frontend-design` and `supabase` plugins were offered for install but aren't enabled in this session, so they weren't used.
- Design guidance came from the built-in artifact design guide plus visual review of screenshots.
