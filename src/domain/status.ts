import type { Fragrance, FragranceStatus, Holding, HoldingFormat } from './types';

export function isOpen(h: Holding): boolean {
  return h.deleted_at === null && h.released_on === null && h.released_how === null;
}

/** A fragrance's status is derived from its ownership history, never stored. */
export function statusOf(f: Fragrance, holdings: readonly Holding[]): FragranceStatus {
  const live = holdings.filter((h) => h.deleted_at === null && h.fragrance_id === f.id);
  if (live.some(isOpen)) return 'collection';
  if (live.length > 0) return 'previously_owned';
  return f.wishlist ? 'wishlist' : 'untracked';
}

export function openFormats(fragranceId: string, holdings: readonly Holding[]): Set<HoldingFormat> {
  const s = new Set<HoldingFormat>();
  for (const h of holdings) if (h.fragrance_id === fragranceId && isOpen(h)) s.add(h.format);
  return s;
}

export function groupBy<T, K extends string>(rows: readonly T[], key: (r: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}
