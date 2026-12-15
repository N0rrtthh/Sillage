import { CONCENTRATION_LABEL, CONCENTRATION_SHORT, FAMILY_LABEL } from './labels';
import type { Concentration, Family, Fragrance, FragranceStatus, Season, Wear } from './types';

export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function haystack(f: Fragrance): string {
  return normalize(
    [
      f.name,
      f.house,
      CONCENTRATION_LABEL[f.concentration],
      CONCENTRATION_SHORT[f.concentration],
      f.family ? FAMILY_LABEL[f.family] : '',
      ...f.notes_top,
      ...f.notes_heart,
      ...f.notes_base,
      f.personal_notes,
    ].join(' | '),
  );
}

/** Every word of the query must appear somewhere: "hermes vetiver" finds Terre d'Hermès if it lists vetiver. */
export function matchesQuery(f: Fragrance, query: string): boolean {
  const q = normalize(query);
  if (!q) return true;
  const h = haystack(f);
  return q.split(' ').every((t) => h.includes(t));
}

export type SortKey = 'name' | 'house' | 'rating' | 'most_worn' | 'last_worn' | 'least_recent' | 'added';

export interface ShelfFilter {
  query: string;
  status: FragranceStatus | 'all';
  family: Family | 'any';
  season: Season | 'any';
  concentration: Concentration | 'any';
  sort: SortKey;
}

export const DEFAULT_FILTER: ShelfFilter = {
  query: '',
  status: 'collection',
  family: 'any',
  season: 'any',
  concentration: 'any',
  sort: 'name',
};

export interface ShelfRow {
  fragrance: Fragrance;
  status: FragranceStatus;
  wearCount: number;
  lastWorn: string | null;
}

export function buildShelfRows(
  fragrances: readonly Fragrance[],
  statusById: ReadonlyMap<string, FragranceStatus>,
  wears: readonly Wear[],
): ShelfRow[] {
  const count = new Map<string, number>();
  const last = new Map<string, string>();
  for (const w of wears) {
    if (w.deleted_at) continue;
    count.set(w.fragrance_id, (count.get(w.fragrance_id) ?? 0) + 1);
    const prev = last.get(w.fragrance_id);
    if (!prev || w.worn_on > prev) last.set(w.fragrance_id, w.worn_on);
  }
  return fragrances
    .filter((f) => !f.deleted_at)
    .map((f) => ({
      fragrance: f,
      status: statusById.get(f.id) ?? 'untracked',
      wearCount: count.get(f.id) ?? 0,
      lastWorn: last.get(f.id) ?? null,
    }));
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function applyFilter(rows: readonly ShelfRow[], filter: ShelfFilter): ShelfRow[] {
  const out = rows.filter(
    (r) =>
      (filter.status === 'all' || r.status === filter.status) &&
      (filter.family === 'any' || r.fragrance.family === filter.family) &&
      (filter.season === 'any' || r.fragrance.seasons.includes(filter.season)) &&
      (filter.concentration === 'any' || r.fragrance.concentration === filter.concentration) &&
      matchesQuery(r.fragrance, filter.query),
  );
  const byName = (a: ShelfRow, b: ShelfRow) =>
    collator.compare(a.fragrance.name, b.fragrance.name) || collator.compare(a.fragrance.house, b.fragrance.house);
  const cmp: Record<SortKey, (a: ShelfRow, b: ShelfRow) => number> = {
    name: byName,
    house: (a, b) => collator.compare(a.fragrance.house, b.fragrance.house) || byName(a, b),
    rating: (a, b) => (b.fragrance.rating ?? 0) - (a.fragrance.rating ?? 0) || byName(a, b),
    most_worn: (a, b) => b.wearCount - a.wearCount || byName(a, b),
    last_worn: (a, b) => (b.lastWorn ?? '').localeCompare(a.lastWorn ?? '') || byName(a, b),
    // Never-worn first, then the longest since last wear: the rotation view.
    least_recent: (a, b) => (a.lastWorn ?? '').localeCompare(b.lastWorn ?? '') || byName(a, b),
    added: (a, b) => b.fragrance.created_at.localeCompare(a.fragrance.created_at) || byName(a, b),
  };
  return out.sort(cmp[filter.sort]);
}
