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
- [x] README (run, test, Supabase setup, deploy) and `docs/DECISIONS.md`

## Tests run

| Suite | Result |
| --- | --- |
| Unit (`npm test`) | 44 passing |
| Database (`npm run test:db`, real PostgreSQL 17, RLS on) | 21 passing; mutation check confirmed the tests catch a broken conflict guard |
| End-to-end (`npm run test:e2e`, Chrome, desktop and Pixel 7) | 28 passing; 84/84 across `--repeat-each=3` after two timing-dependent selectors were fixed |
| Typecheck and lint | clean |
| Production build | succeeds, no chunk warnings |
| Cloud-configured build pointed at an unreachable server | Supabase chunk loads on demand; sign-in shows "Can't reach the server"; sign-up validation works; no page errors |
| Visual review | 28 screenshots (7 screens × phone and desktop × light and dark) inspected and the issues fixed: hero bottle sizing, stat cards overflowing, old-style numerals, hidden shelf tab, long hemisphere labels |

## Not verified, needs your setup

- [ ] **Against a real Supabase project.** The adapter (`src/sync/supabase.ts`) and the auth flows have never talked to a live project. The schema and sync logic are verified on real Postgres with an `auth` stub, but the hosted Auth emails, redirects and PostgREST error shapes are not. Follow the README's Supabase steps, then try: sign up, confirm by email, add a fragrance on device A, see it on device B, edit on both while offline, reconnect.
- [ ] Real phones. Mobile was tested by emulation (Pixel 7 viewport and touch in Chrome), not on a physical iOS or Android device. Check the install prompt and safe areas on an iPhone.

## Known limitations

- No account deletion in the app (delete the user in the Supabase dashboard; rows cascade).
- No photos. Bottles are drawn as SVG.
- The suggestion log (fatigue data) is per device and isn't synced.
- Last-writer-wins resolves conflicts per row, not per field: two devices editing different fields of the same fragrance offline keep only the later edit.
- The sync cursor relies on sequence order. A rare out-of-order commit could skip a row until "Full resync" (see DECISIONS).
- A wrong client clock affects conflict resolution. Clamping limits the damage to 5 minutes into the future.
- No public fragrance catalogue: you enter fragrances yourself.

## Skills and tools

- The "Impeccable" and "USLop" skills don't exist in the available catalog, so they weren't used.
- The `frontend-design` and `supabase` plugins were offered for install but aren't enabled in this session, so they weren't used.
- Design guidance came from the built-in artifact design guide plus visual review of screenshots.
