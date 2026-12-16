import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { dayOfMonth, daysBetween, formatMonth, weekdayOf } from '../../domain/dates';
import { CONCENTRATION_SHORT, OCCASION_LABEL } from '../../domain/labels';
import type { Wear } from '../../domain/types';
import { Bottle } from '../components/Bottle';
import { FragranceArt } from '../components/FragranceArt';
import { WearSheet } from '../components/EditSheets';
import { Stars } from '../components/Fields';
import { Icon } from '../components/Icon';
import { useLibrary, useToday } from '../library';
import { Skeleton } from '../components/Skeleton';

const PAGE = 120;

export function JournalScreen() {
  const lib = useLibrary();
  const today = useToday();
  const [sheet, setSheet] = useState<{ open: boolean; wear: Wear | null }>({ open: false, wear: null });
  const [limit, setLimit] = useState(PAGE);

  const sorted = useMemo(
    () => (lib ? [...lib.wears].sort((a, b) => b.worn_on.localeCompare(a.worn_on) || b.created_at.localeCompare(a.created_at)) : []),
    [lib],
  );

  const stats = useMemo(() => {
    const last30 = sorted.filter((w) => {
      const d = daysBetween(w.worn_on, today);
      return d >= 0 && d < 30;
    });
    const counts = new Map<string, number>();
    for (const w of last30) counts.set(w.fragrance_id, (counts.get(w.fragrance_id) ?? 0) + 1);
    let top: string | null = null;
    let topN = 0;
    for (const [id, n] of counts) if (n > topN) [top, topN] = [id, n];
    const ownedWorn = lib ? lib.collection.filter((f) => counts.has(f.id)).length : 0;
    return { wears: last30.length, distinct: counts.size, top, topN, ownedWorn };
  }, [sorted, today, lib]);

  const months = useMemo(() => {
    const m = new Map<string, Wear[]>();
    for (const w of sorted.slice(0, limit)) {
      const k = w.worn_on.slice(0, 7);
      const list = m.get(k);
      if (list) list.push(w);
      else m.set(k, [w]);
    }
    return [...m.entries()];
  }, [sorted, limit]);

  if (!lib) return <Skeleton />;
  const top = stats.top ? lib.byId.get(stats.top) : undefined;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Journal</h1>
          <p className="sub">
            {sorted.length} {sorted.length === 1 ? 'wear' : 'wears'} recorded
          </p>
        </div>
        <button
          type="button"
          className="btn primary"
          disabled={lib.fragrances.length === 0}
          onClick={() => setSheet({ open: true, wear: null })}
        >
          <Icon name="plus" /> Log a wear
        </button>
      </div>

      {sorted.length > 0 ? (
        <div className="kpis" aria-label="Last 30 days">
          <div className="stat">
            <b>{stats.wears}</b>
            <span>wears, last 30 days</span>
          </div>
          <div className="stat">
            <b>
              {stats.ownedWorn}
              <small>/{lib.collection.length}</small>
            </b>
            <span>of collection worn</span>
          </div>
          <div className="stat">
            <b className="text">{top ? top.name : '–'}</b>
            <span>{top ? `most worn (${stats.topN}×)` : 'most worn'}</span>
          </div>
        </div>
      ) : (
        <div className="empty">
          <Bottle family="woody" concentration="edt" size={100} />
          <h2>No wears yet</h2>
          <p>Each time you wear something, log it here or tap “Wear today”. Suggestions and rotation learn from this journal.</p>
          {lib.fragrances.length === 0 ? (
            <Link to="/shelf/new" className="btn primary">
              <Icon name="plus" /> Add a fragrance first
            </Link>
          ) : (
            <button type="button" className="btn primary" onClick={() => setSheet({ open: true, wear: null })}>
              Log your first wear
            </button>
          )}
        </div>
      )}

      {months.map(([month, wears]) => (
        <section className="month" key={month} aria-label={formatMonth(month)}>
          <h2>{formatMonth(month)}</h2>
          <ul className="list">
            {wears.map((w) => {
              const f = lib.byId.get(w.fragrance_id)!;
              return (
                <li key={w.id}>
                  <button
                    type="button"
                    className="item"
                    style={{ gridTemplateColumns: '44px 34px minmax(0,1fr) auto' }}
                    onClick={() => setSheet({ open: true, wear: w })}
                  >
                    <span className="day">
                      <b>{dayOfMonth(w.worn_on)}</b>
                      <span>{weekdayOf(w.worn_on).slice(0, 3)}</span>
                    </span>
                    <FragranceArt fragrance={f} size={30} />
                    <span>
                      <span className="title" style={{ display: 'block' }}>
                        {f.name}
                      </span>
                      <span className="meta" style={{ display: 'block' }}>
                        {[
                          f.house + (CONCENTRATION_SHORT[f.concentration] ? ` ${CONCENTRATION_SHORT[f.concentration]}` : ''),
                          w.occasion ? OCCASION_LABEL[w.occasion] : null,
                          w.note || null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <span className="end">
                      <Stars value={w.rating} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {sorted.length > limit ? (
        <div className="row" style={{ justifyContent: 'center', marginTop: 20 }}>
          <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>
            Show earlier wears
          </button>
        </div>
      ) : null}

      <WearSheet open={sheet.open} wear={sheet.wear} fragrances={lib.fragrances} onClose={() => setSheet({ open: false, wear: null })} />
    </>
  );
}
