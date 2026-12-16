import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getMeta, setMeta } from '../../db/db';
import { repo } from '../../db/repo';
import { formatDate, relativeDays, weekdayOf, type DayPart } from '../../domain/dates';
import { CONCENTRATION_SHORT, DAY_PART_LABEL, FAMILY_COLOR, OCCASION_LABEL, SEASON_LABEL } from '../../domain/labels';
import {
  gatheringDust,
  indexSuggestions,
  pickForToday,
  scoreFragrance,
  tasteProfile,
  wishlistMatches,
  type ScoreContext,
  type Scored,
} from '../../domain/recommend';
import { OCCASIONS, type Occasion } from '../../domain/types';
import { Bottle } from '../components/Bottle';
import { FragranceArt } from '../components/FragranceArt';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { startOfLocalDay, useDayPart, useLibrary, usePref, useSeason, useToday } from '../library';
import { Skeleton } from '../components/Skeleton';
import { ThemeToggle } from '../components/ThemeToggle';

interface StoredPicks {
  date: string;
  occasion: Occasion | null;
  /** picks made by day are drawn again at night, and the other way round */
  dayPart?: DayPart;
  ids: string[];
}

export function TodayScreen() {
  const lib = useLibrary();
  const today = useToday();
  const { season } = useSeason(today);
  const dayPart = useDayPart();
  const [occasion, setOccasion] = usePref<Occasion | null>('occasion', null);
  const suggestions = useLiveQuery(() => db.suggestions.toArray(), []);
  const stored = useLiveQuery(() => getMeta<StoredPicks | null>('today:picks', null), []);
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const ctx = useMemo<ScoreContext | null>(() => {
    if (!lib || !suggestions) return null;
    return {
      today,
      startOfToday: startOfLocalDay(today),
      season,
      occasion,
      dayPart,
      wearsByFragrance: lib.wearsBy,
      suggestionsByFragrance: indexSuggestions(suggestions),
    };
  }, [lib, suggestions, today, season, occasion, dayPart]);

  // Picks stay stable for the day or night (and occasion); new ones are drawn when
  // night falls, the next day, or when you ask for others. What was shown is remembered so tomorrow
  // offers something different.
  const picks: Scored[] | null = useMemo(() => {
    if (!lib || !ctx || stored === undefined) return null;
    if (stored && stored.date === today && stored.occasion === occasion && stored.dayPart === dayPart) {
      const kept = stored.ids.map((id) => lib.byId.get(id)).filter((f) => f && lib.statusById.get(f.id) === 'collection');
      if (kept.length === stored.ids.length && kept.length > 0) return kept.map((f) => scoreFragrance(f!, ctx));
    }
    const start = startOfLocalDay(today);
    const skippedToday = new Set(
      (suggestions ?? [])
        .filter((e) => e.source === 'today' && e.outcome === 'skipped' && Date.parse(e.at) >= start)
        .map((e) => e.fragrance_id),
    );
    return pickForToday(lib.collection, ctx, 3, skippedToday);
  }, [lib, ctx, stored, today, occasion, dayPart, suggestions]);

  useEffect(() => {
    if (!picks || stored === undefined) return;
    const ids = picks.map((p) => p.fragrance.id);
    const same =
      stored && stored.date === today && stored.occasion === occasion && stored.dayPart === dayPart && stored.ids.join() === ids.join();
    if (same || ids.length === 0) return;
    void (async () => {
      await setMeta('today:picks', { date: today, occasion, dayPart, ids } satisfies StoredPicks);
      await repo.logSuggestions(ids, 'today', 'shown');
    })();
  }, [picks, stored, today, occasion, dayPart]);

  useEffect(() => {
    void repo.pruneSuggestions();
  }, []);

  if (!lib || !picks || !ctx) return <Skeleton variant="today" label="Opening your shelf…" />;

  const wornToday = new Set(lib.wears.filter((w) => w.worn_on === today).map((w) => w.fragrance_id));
  const dust = gatheringDust(lib.collection, lib.wearsBy, today).filter((d) => !picks.some((p) => p.fragrance.id === d.fragrance.id));
  const owned = lib.fragrances.filter((f) => {
    const s = lib.statusById.get(f.id);
    return s === 'collection' || s === 'previously_owned';
  });
  const wishlist = lib.fragrances.filter((f) => lib.statusById.get(f.id) === 'wishlist');
  const matches = wishlistMatches(wishlist, tasteProfile(owned, lib.wearsBy, today), 4);

  const wear = async (id: string) => {
    setBusy(true);
    try {
      const wearId = await repo.logWear({ fragrance_id: id, worn_on: today, occasion, rating: null, note: '' });
      await repo.logSuggestions([id], 'today', 'worn');
      toast.show(`Logged ${lib.byId.get(id)?.name ?? 'wear'} for today`, {
        action: { label: 'Undo', run: () => repo.deleteWear(wearId).then(() => undefined) },
      });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const others = async () => {
    await repo.logSuggestions(
      picks.map((p) => p.fragrance.id),
      'today',
      'skipped',
    );
    await setMeta('today:picks', null);
  };

  const [hero, ...alts] = picks;

  return (
    <>
      <div className="context-row">
        <div className="dateline-row">
          <p className="dateline">
            {weekdayOf(today)} {formatDate(today, false)} · {SEASON_LABEL[season]} · {DAY_PART_LABEL[dayPart]}
          </p>
          <ThemeToggle className="mobile-only" />
        </div>
        <h1>{hero ? (dayPart === 'night' ? 'Tonight, wear' : 'Today, wear') : 'Your shelf awaits'}</h1>
        {lib.collection.length > 0 ? (
          <div className="chips scroll" role="group" aria-label="Occasion">
            <button type="button" className="chip" aria-pressed={occasion === null} onClick={() => setOccasion(null)}>
              Any occasion
            </button>
            {OCCASIONS.map((o) => (
              <button
                key={o}
                type="button"
                className="chip"
                aria-pressed={occasion === o}
                onClick={() => setOccasion(occasion === o ? null : o)}
              >
                {OCCASION_LABEL[o]}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {hero ? (
        <>
          <article
            className="hero"
            style={{ ['--fam' as string]: FAMILY_COLOR[hero.fragrance.family ?? 'none'] }}
            aria-label="Top suggestion"
          >
            <div className="glow" />
            <div className="bottle-wrap">
              <FragranceArt fragrance={hero.fragrance} size={240} />
            </div>
            <div>
              <p className="kicker">{hero.daysSinceWorn === null ? 'Never worn' : `Last worn ${relativeDays(hero.lastWorn!, today)}`}</p>
              <h2>{hero.fragrance.name}</h2>
              <p className="house">
                {hero.fragrance.house} {CONCENTRATION_SHORT[hero.fragrance.concentration]}
              </p>
              <ul className="reasons">
                {hero.reasons
                  .filter((r) => r.weight > 0)
                  .slice(0, 3)
                  .map((r) => (
                    <li key={r.text}>{r.text}</li>
                  ))}
              </ul>
              <div className="row actions">
                {wornToday.has(hero.fragrance.id) ? (
                  <span className="done">
                    <Icon name="check" /> Worn today
                  </span>
                ) : (
                  <button type="button" className="btn on-field" disabled={busy} onClick={() => wear(hero.fragrance.id)}>
                    <Icon name="drop" /> Wear today
                  </button>
                )}
                <Link className="btn ghost-field" to={`/f/${hero.fragrance.id}`}>
                  Details
                </Link>
              </div>
            </div>
          </article>

          {alts.length > 0 ? (
            <div className="alts">
              {alts.map((s) => (
                <article className="alt" key={s.fragrance.id}>
                  <Link to={`/f/${s.fragrance.id}`} className="top" style={{ color: 'inherit', textDecoration: 'none' }}>
                    <FragranceArt fragrance={s.fragrance} size={40} />
                    <span>
                      <span className="name" style={{ display: 'block' }}>
                        {s.fragrance.name}
                      </span>
                      <span className="muted small">{s.fragrance.house}</span>
                    </span>
                  </Link>
                  <p className="why">
                    {s.reasons
                      .filter((r) => r.weight > 0)
                      .slice(0, 2)
                      .map((r) => r.text)
                      .join(' · ') || 'A change of pace'}
                  </p>
                  {wornToday.has(s.fragrance.id) ? (
                    <span className="small muted">
                      <b>Worn today</b>
                    </span>
                  ) : (
                    <button type="button" className="btn small" disabled={busy} onClick={() => wear(s.fragrance.id)}>
                      Wear this instead
                    </button>
                  )}
                </article>
              ))}
            </div>
          ) : null}
          {lib.collection.length > picks.length ? (
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn quiet" onClick={others}>
                <Icon name="refresh" /> Suggest others
              </button>
              <Link to="/spin" className="btn quiet">
                <Icon name="spin" /> Leave it to chance
              </Link>
            </div>
          ) : null}
        </>
      ) : (
        <EmptyToday hasAny={lib.fragrances.length > 0} />
      )}

      {dust.length > 0 ? (
        <section className="section" aria-labelledby="dust-h">
          <div className="head">
            <h2 id="dust-h">Gathering dust</h2>
            <Link to="/shelf?sort=least_recent" className="small">
              See rotation
            </Link>
          </div>
          <ul className="list grid2">
            {dust.map(({ fragrance: f, daysSinceWorn }) => (
              <li key={f.id}>
                <Link className="item" to={`/f/${f.id}`}>
                  <FragranceArt fragrance={f} size={34} />
                  <span>
                    <span className="title" style={{ display: 'block' }}>
                      {f.name}
                    </span>
                    <span className="meta" style={{ display: 'block' }}>
                      {f.house}
                    </span>
                  </span>
                  <span className="end">{daysSinceWorn === null ? 'Never worn' : `${daysSinceWorn} days`}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {matches.length > 0 ? (
        <section className="section" aria-labelledby="wish-h">
          <div className="head">
            <h2 id="wish-h">From your wishlist</h2>
            <Link to="/shelf?status=wishlist" className="small">
              Wishlist
            </Link>
          </div>
          <ul className="list grid2">
            {matches.map((m) => (
              <li key={m.fragrance.id}>
                <Link className="item" to={`/f/${m.fragrance.id}`}>
                  <FragranceArt fragrance={m.fragrance} size={34} />
                  <span>
                    <span className="title" style={{ display: 'block' }}>
                      {m.fragrance.name}
                    </span>
                    <span className="meta" style={{ display: 'block' }}>
                      {m.reason}
                    </span>
                  </span>
                  <span />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function EmptyToday({ hasAny }: { hasAny: boolean }) {
  return (
    <div className="empty">
      <Bottle family="floral" concentration="edp" size={120} />
      <h2>{hasAny ? 'Nothing in your collection yet' : 'Start your shelf'}</h2>
      <p>
        {hasAny
          ? 'Your fragrances are on the wishlist or previously owned. Add a bottle, decant or sample you have now and Sillage will suggest what to wear.'
          : 'Add the fragrances you own. Sillage learns from what you wear and suggests something different each day.'}
      </p>
      <div className="row" style={{ justifyContent: 'center' }}>
        <Link className="btn primary" to="/shelf/new">
          <Icon name="plus" /> Add a fragrance
        </Link>
        {!hasAny ? (
          <Link className="btn" to="/settings#data">
            Import a backup
          </Link>
        ) : null}
      </div>
    </div>
  );
}
