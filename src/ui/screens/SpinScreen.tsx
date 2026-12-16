import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { repo } from '../../db/repo';
import { relativeDays } from '../../domain/dates';
import { CONCENTRATION_SHORT, FORMAT_LABEL, OCCASION_LABEL, SEASON_LABEL } from '../../domain/labels';
import { indexSuggestions, type ScoreContext } from '../../domain/recommend';
import { DEFAULT_ROULETTE, rouletteOdds, spin, type Odds, type RouletteOptions } from '../../domain/roulette';
import { FORMATS, OCCASIONS, SEASONS, type Occasion } from '../../domain/types';
import { Bottle } from '../components/Bottle';
import { FragranceArt } from '../components/FragranceArt';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { startOfLocalDay, useDayPart, useLibrary, usePref, useSeason, useToday } from '../library';
import { Skeleton } from '../components/Skeleton';

const ROW = 72;
const WINDOW_TOP = ROW; // the marker sits on the middle of three visible rows

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function SpinScreen() {
  const lib = useLibrary();
  const today = useToday();
  const { season } = useSeason(today);
  const dayPart = useDayPart();
  const [occasion, setOccasion] = usePref<Occasion | null>('occasion', null);
  const [opts, setOpts] = usePref<RouletteOptions>('roulette', DEFAULT_ROULETTE);
  const suggestions = useLiveQuery(() => db.suggestions.toArray(), []);
  const toast = useToast();
  const [result, setResult] = useState<Odds | null>(null);
  const [reel, setReel] = useState<string[]>([]);
  const [offset, setOffset] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const busy = useRef(false);
  const options: RouletteOptions = { ...DEFAULT_ROULETTE, ...opts };

  const odds = useMemo(() => {
    if (!lib || !suggestions) return [];
    const ctx: ScoreContext = {
      today,
      startOfToday: startOfLocalDay(today),
      season,
      occasion,
      dayPart,
      wearsByFragrance: lib.wearsBy,
      suggestionsByFragrance: indexSuggestions(suggestions),
    };
    return rouletteOdds(lib.collection, lib.formatsById, ctx, options);
    // options is rebuilt each render from opts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib, suggestions, today, season, occasion, dayPart, opts]);

  // If filters change after a spin, the old result may no longer qualify.
  useEffect(() => {
    if (result && !spinning && !odds.some((o) => o.scored.fragrance.id === result.scored.fragrance.id)) setResult(null);
  }, [odds, result, spinning]);

  if (!lib) return <Skeleton variant="detail" />;

  const update = (patch: Partial<RouletteOptions>) => void setOpts({ ...options, ...patch });

  const doSpin = async (skipCurrent: boolean) => {
    if (busy.current) return;
    let pool = odds;
    if (skipCurrent && result) {
      await repo.logSuggestions([result.scored.fragrance.id], 'roulette', 'skipped');
      // The skip lowers its score; remove it from this spin entirely if anything else is left.
      const rest = pool.filter((o) => o.scored.fragrance.id !== result.scored.fragrance.id);
      if (rest.length > 0) {
        const total = rest.reduce((s, o) => s + o.probability, 0);
        pool = rest.map((o) => ({ ...o, probability: o.probability / total }));
      }
    }
    const pick = spin(pool, Math.random);
    if (!pick) return;
    const names = pool.map((o) => o.scored.fragrance.name);
    const filler = Array.from({ length: 24 }, () => names[Math.floor(Math.random() * names.length)]!);
    const strip = [' ', ...filler, pick.scored.fragrance.name, ' '];
    const target = (strip.length - 2) * ROW - WINDOW_TOP;
    setResult(null);
    setReel(strip);
    if (reducedMotion()) {
      setOffset(target);
      setResult(pick);
      await repo.logSuggestions([pick.scored.fragrance.id], 'roulette', 'shown');
      return;
    }
    // Jump back to the top without animating, then animate down to the pick.
    busy.current = true;
    setSpinning(false);
    setOffset(0);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setSpinning(true);
        setOffset(target);
      }),
    );
    const finish = async () => {
      busy.current = false;
      setSpinning(false);
      setResult(pick);
      await repo.logSuggestions([pick.scored.fragrance.id], 'roulette', 'shown');
    };
    const el = listRef.current;
    let done = false;
    const onEnd = () => {
      if (done) return;
      done = true;
      el?.removeEventListener('transitionend', onEnd);
      void finish();
    };
    el?.addEventListener('transitionend', onEnd);
    setTimeout(onEnd, 2600); // in case transitionend never fires (tab hidden)
  };

  const wear = async () => {
    if (!result) return;
    try {
      const id = result.scored.fragrance.id;
      const wid = await repo.logWear({ fragrance_id: id, worn_on: today, occasion, rating: null, note: '' });
      await repo.logSuggestions([id], 'roulette', 'worn');
      toast.show(`Wearing ${result.scored.fragrance.name} today`, {
        action: { label: 'Undo', run: () => repo.deleteWear(wid).then(() => undefined) },
      });
      setResult(null);
      setReel([]);
    } catch (e) {
      toast.error(e);
    }
  };

  const r = result?.scored;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Roulette</h1>
          <p className="sub">
            {odds.length} in the draw · {SEASON_LABEL[season]}
          </p>
        </div>
      </div>

      {lib.collection.length === 0 ? (
        <div className="empty">
          <Bottle family="citrus" concentration="edt" size={100} />
          <h2>Nothing to spin yet</h2>
          <p>Roulette picks from fragrances you currently own. Add one with a bottle, decant or sample.</p>
          <Link to="/shelf/new" className="btn primary">
            <Icon name="plus" /> Add a fragrance
          </Link>
        </div>
      ) : (
        <>
          <div className="reel-wrap">
            <div className="reel" aria-hidden="true">
              <ul
                ref={listRef}
                style={{
                  transform: `translateY(${-offset}px)`,
                  transition: spinning ? 'transform 2.2s cubic-bezier(0.12, 0.72, 0.18, 1)' : 'none',
                }}
              >
                {(reel.length ? reel : [' ', odds.length ? 'Ready when you are' : 'No matches', ' ']).map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
              <div className="reel-marker" />
            </div>
            <div className="reel-foot">
              <button type="button" className="btn on-field" disabled={spinning || odds.length === 0} onClick={() => void doSpin(false)}>
                <Icon name="spin" /> {spinning ? 'Spinning…' : result ? 'Spin from scratch' : 'Spin'}
              </button>
            </div>
          </div>

          <div aria-live="polite">
            {r && result ? (
              <article className="section-card" style={{ marginTop: 16 }}>
                <div className="detail-head" style={{ gridTemplateColumns: '72px minmax(0,1fr)' }}>
                  <FragranceArt fragrance={r.fragrance} size={72} />
                  <div>
                    <p className="muted small">
                      1 in {Math.max(1, Math.round(1 / result.probability))} chance ·{' '}
                      {r.lastWorn ? `last worn ${relativeDays(r.lastWorn, today)}` : 'never worn'}
                    </p>
                    <h2 style={{ fontSize: 32 }}>{r.fragrance.name}</h2>
                    <p className="muted">
                      {r.fragrance.house} {CONCENTRATION_SHORT[r.fragrance.concentration]}
                    </p>
                  </div>
                </div>
                {r.reasons.length ? (
                  <div className="chips" style={{ marginTop: 12 }}>
                    {r.reasons.map((x) => (
                      <span key={x.text} className="chip static" style={x.weight < 0 ? { opacity: 0.7 } : undefined}>
                        {x.weight > 0 ? '+ ' : '– '}
                        {x.text}
                      </span>
                    ))}
                  </div>
                ) : null}
                <div className="row" style={{ marginTop: 16 }}>
                  <button type="button" className="btn primary" onClick={wear}>
                    <Icon name="drop" /> Wear it
                  </button>
                  <button type="button" className="btn" onClick={() => void doSpin(true)} disabled={spinning || odds.length < 2}>
                    <Icon name="refresh" /> Not today, spin again
                  </button>
                  <Link className="btn quiet" to={`/f/${r.fragrance.id}`}>
                    Details
                  </Link>
                </div>
              </article>
            ) : null}
          </div>

          <section className="section" aria-labelledby="draw-h">
            <h2 id="draw-h" style={{ marginBottom: 12 }}>
              What goes in the draw
            </h2>
            <div className="section-card form-grid">
              <fieldset>
                <legend>Occasion</legend>
                <div className="chips">
                  <button type="button" className="chip" aria-pressed={occasion === null} onClick={() => setOccasion(null)}>
                    Any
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
              </fieldset>
              {occasion ? (
                <label className="check">
                  <input type="checkbox" checked={options.occasionStrict} onChange={(e) => update({ occasionStrict: e.target.checked })} />{' '}
                  Only fragrances tagged for {OCCASION_LABEL[occasion].toLowerCase()}
                </label>
              ) : null}
              <div className="form-grid two">
                <div className="field">
                  <label htmlFor="r-season" className="label">
                    Season
                  </label>
                  <select
                    id="r-season"
                    className="input"
                    value={options.season}
                    onChange={(e) => update({ season: e.target.value as RouletteOptions['season'] })}
                  >
                    <option value="current">This season ({SEASON_LABEL[season].toLowerCase()})</option>
                    <option value="any">Any season</option>
                    {SEASONS.map((s) => (
                      <option key={s} value={s}>
                        {SEASON_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="r-rest" className="label">
                    Skip anything worn in the last
                  </label>
                  <select
                    id="r-rest"
                    className="input"
                    value={options.excludeWornWithinDays}
                    onChange={(e) => update({ excludeWornWithinDays: Number(e.target.value) })}
                  >
                    <option value={0}>Don’t skip</option>
                    <option value={1}>Day</option>
                    <option value={3}>3 days</option>
                    <option value={7}>Week</option>
                    <option value={14}>2 weeks</option>
                    <option value={30}>Month</option>
                  </select>
                </div>
              </div>
              <fieldset>
                <legend>Include</legend>
                <div className="chips">
                  {FORMATS.map((f) => {
                    const on = options.formats.includes(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        className="chip"
                        aria-pressed={on}
                        onClick={() => {
                          const next = on ? options.formats.filter((x) => x !== f) : [...options.formats, f];
                          if (next.length > 0) update({ formats: next });
                        }}
                      >
                        {FORMAT_LABEL[f]}s
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <div className="field">
                <label htmlFor="r-temp" className="label">
                  Surprise{' '}
                  <span className="hint">
                    {options.temperature <= 1.5 ? 'favourites dominate' : options.temperature >= 6 ? 'nearly even odds' : 'balanced'}
                  </span>
                </label>
                <input
                  id="r-temp"
                  type="range"
                  min={1}
                  max={8}
                  step={0.5}
                  value={options.temperature}
                  onChange={(e) => update({ temperature: Number(e.target.value) })}
                  style={{ accentColor: 'var(--wine)', minHeight: 44 }}
                />
              </div>
            </div>
            {odds.length === 0 ? (
              <p className="notice warn" style={{ marginTop: 12 }}>
                No fragrance matches these settings. Widen the season, include more formats or skip fewer days.
              </p>
            ) : (
              <details style={{ marginTop: 12 }}>
                <summary>See the odds</summary>
                <ul className="odds">
                  {odds.map((o) => (
                    <li key={o.scored.fragrance.id}>
                      <div>
                        <Link to={`/f/${o.scored.fragrance.id}`}>{o.scored.fragrance.name}</Link>
                        <div className="bar">
                          <i style={{ width: `${Math.max(2, o.probability * 100)}%` }} />
                        </div>
                      </div>
                      <span className="pct">{(o.probability * 100).toFixed(o.probability < 0.1 ? 1 : 0)}%</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </>
      )}
    </>
  );
}
