import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { relativeDays } from '../../domain/dates';
import { CONCENTRATION_LABEL, CONCENTRATION_SHORT, FAMILY_LABEL, SEASON_LABEL, STATUS_LABEL } from '../../domain/labels';
import { applyFilter, buildShelfRows, DEFAULT_FILTER, type ShelfFilter, type SortKey } from '../../domain/search';
import { CONCENTRATIONS, FAMILIES, SEASONS, type FragranceStatus } from '../../domain/types';
import { Bottle } from '../components/Bottle';
import { FragranceArt } from '../components/FragranceArt';
import { Icon } from '../components/Icon';
import { Stars } from '../components/Fields';
import { useLibrary, useToday } from '../library';
import { Skeleton } from '../components/Skeleton';

const STATUS_TABS: { value: ShelfFilter['status']; label: string }[] = [
  { value: 'collection', label: 'Collection' },
  { value: 'wishlist', label: 'Wishlist' },
  { value: 'previously_owned', label: 'Past' },
  { value: 'all', label: 'All' },
];

const SORTS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'house', label: 'House' },
  { value: 'rating', label: 'Your rating' },
  { value: 'most_worn', label: 'Most worn' },
  { value: 'last_worn', label: 'Recently worn' },
  { value: 'least_recent', label: 'Longest unworn' },
  { value: 'added', label: 'Recently added' },
];

function readFilter(p: URLSearchParams): ShelfFilter {
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const v = p.get(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  };
  return {
    query: p.get('q') ?? '',
    status: pick<ShelfFilter['status']>(
      'status',
      ['collection', 'wishlist', 'previously_owned', 'untracked', 'all'],
      DEFAULT_FILTER.status,
    ),
    family: pick<ShelfFilter['family']>('family', ['any', ...FAMILIES], 'any'),
    season: pick<ShelfFilter['season']>('season', ['any', ...SEASONS], 'any'),
    concentration: pick<ShelfFilter['concentration']>('conc', ['any', ...CONCENTRATIONS], 'any'),
    sort: pick<SortKey>(
      'sort',
      SORTS.map((s) => s.value),
      'name',
    ),
  };
}

export function ShelfScreen() {
  const lib = useLibrary();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const filter = readFilter(params);

  const set = (key: string, value: string, fallback: string) => {
    const next = new URLSearchParams(params);
    if (value === fallback || value === '') next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const rows = useMemo(() => (lib ? buildShelfRows(lib.fragrances, lib.statusById, lib.wears) : []), [lib]);
  const shown = useMemo(() => applyFilter(rows, filter), [rows, filter]);
  const counts = useMemo(() => {
    const c: Record<FragranceStatus | 'all', number> = { collection: 0, wishlist: 0, previously_owned: 0, untracked: 0, all: rows.length };
    for (const r of rows) c[r.status]++;
    return c;
  }, [rows]);

  if (!lib) return <Skeleton label="Opening your shelf…" />;

  const filtered = filter.family !== 'any' || filter.season !== 'any' || filter.concentration !== 'any' || filter.query !== '';

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Shelf</h1>
          <p className="sub">
            {counts.collection} in your collection · {counts.wishlist} on the wishlist
          </p>
        </div>
        <Link to="/shelf/new" className="btn primary">
          <Icon name="plus" /> Add fragrance
        </Link>
      </div>

      <div className="toolbar">
        <div className="search">
          <Icon name="search" />
          <label htmlFor="shelf-q" className="sr-only">
            Search
          </label>
          <input
            id="shelf-q"
            className="input"
            type="search"
            placeholder="Search name, house, notes"
            value={filter.query}
            onChange={(e) => set('q', e.target.value, '')}
          />
        </div>
        <div className="segmented" role="group" aria-label="Show">
          {STATUS_TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={filter.status === t.value}
              onClick={() => set('status', t.value, DEFAULT_FILTER.status)}
            >
              {t.label} <span className="muted">{counts[t.value]}</span>
            </button>
          ))}
        </div>
        <div className="filters">
          <label className="sr-only" htmlFor="f-family">
            Family
          </label>
          <select id="f-family" className="input" value={filter.family} onChange={(e) => set('family', e.target.value, 'any')}>
            <option value="any">Any family</option>
            {FAMILIES.map((f) => (
              <option key={f} value={f}>
                {FAMILY_LABEL[f]}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="f-season">
            Season
          </label>
          <select id="f-season" className="input" value={filter.season} onChange={(e) => set('season', e.target.value, 'any')}>
            <option value="any">Any season</option>
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {SEASON_LABEL[s]}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="f-conc">
            Concentration
          </label>
          <select id="f-conc" className="input" value={filter.concentration} onChange={(e) => set('conc', e.target.value, 'any')}>
            <option value="any">Any strength</option>
            {CONCENTRATIONS.map((c) => (
              <option key={c} value={c}>
                {CONCENTRATION_LABEL[c]}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="f-sort">
            Sort by
          </label>
          <select id="f-sort" className="input" value={filter.sort} onChange={(e) => set('sort', e.target.value, 'name')}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                Sort: {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="empty">
          <Bottle family={null} concentration="edt" size={90} />
          {rows.length === 0 ? (
            <>
              <h2>No fragrances yet</h2>
              <p>Add what you own, what you used to own and what you’d like to try.</p>
              <Link to="/shelf/new" className="btn primary">
                <Icon name="plus" /> Add your first
              </Link>
            </>
          ) : (
            <>
              <h2>Nothing matches</h2>
              <p>
                {filtered
                  ? 'Try fewer filters or a different search.'
                  : `No fragrances are marked “${STATUS_LABEL[filter.status as FragranceStatus] ?? 'this'}” yet.`}
              </p>
              {filtered ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setParams(filter.status === DEFAULT_FILTER.status ? {} : { status: filter.status }, { replace: true })}
                >
                  Clear filters
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : (
        <>
          <p className="muted small" style={{ marginBottom: 8 }} aria-live="polite">
            {shown.length} {shown.length === 1 ? 'fragrance' : 'fragrances'}
          </p>
          <ul className="list grid2">
            {shown.map((r) => (
              <li key={r.fragrance.id}>
                <Link className="item" to={`/f/${r.fragrance.id}`}>
                  <FragranceArt fragrance={r.fragrance} size={34} />
                  <span>
                    <span className="title" style={{ display: 'block' }}>
                      {r.fragrance.name}
                    </span>
                    <span className="meta" style={{ display: 'block' }}>
                      {r.fragrance.house} {CONCENTRATION_SHORT[r.fragrance.concentration]}
                      {filter.status === 'all' ? ` · ${STATUS_LABEL[r.status]}` : ''}
                    </span>
                  </span>
                  <span className="end">
                    {filter.sort === 'rating' ? (
                      <Stars value={r.fragrance.rating} />
                    ) : r.lastWorn ? (
                      <>
                        {relativeDays(r.lastWorn, today)}
                        <br />
                        {r.wearCount} {r.wearCount === 1 ? 'wear' : 'wears'}
                      </>
                    ) : r.status === 'collection' ? (
                      'Never worn'
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
