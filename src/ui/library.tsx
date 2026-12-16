import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setMeta } from '../db/db';
import { dayPartOf, localDate, msToNextDayPart, seasonOf, type DayPart } from '../domain/dates';
import { indexWears } from '../domain/recommend';
import { openFormats, statusOf } from '../domain/status';
import type { Fragrance, FragranceStatus, Hemisphere, Holding, HoldingFormat, Relation, Season, Wear } from '../domain/types';

export interface Library {
  fragrances: Fragrance[];
  byId: Map<string, Fragrance>;
  holdings: Holding[];
  wears: Wear[];
  relations: Relation[];
  statusById: Map<string, FragranceStatus>;
  formatsById: Map<string, Set<HoldingFormat>>;
  wearsBy: Map<string, Wear[]>;
  collection: Fragrance[];
}

const Ctx = createContext<Library | undefined>(undefined);

function build(f: Fragrance[], h: Holding[], w: Wear[], r: Relation[]): Library {
  const fragrances = f.filter((x) => !x.deleted_at);
  const byId = new Map(fragrances.map((x) => [x.id, x]));
  const holdings = h.filter((x) => !x.deleted_at && byId.has(x.fragrance_id));
  const wears = w.filter((x) => !x.deleted_at && byId.has(x.fragrance_id));
  const relations = r.filter((x) => !x.deleted_at && byId.has(x.from_id) && byId.has(x.to_id));
  const holdingsBy = new Map<string, Holding[]>();
  for (const x of holdings) {
    const l = holdingsBy.get(x.fragrance_id);
    if (l) l.push(x);
    else holdingsBy.set(x.fragrance_id, [x]);
  }
  const statusById = new Map<string, FragranceStatus>();
  const formatsById = new Map<string, Set<HoldingFormat>>();
  for (const x of fragrances) {
    const hs = holdingsBy.get(x.id) ?? [];
    statusById.set(x.id, statusOf(x, hs));
    formatsById.set(x.id, openFormats(x.id, hs));
  }
  return {
    fragrances,
    byId,
    holdings,
    wears,
    relations,
    statusById,
    formatsById,
    wearsBy: indexWears(wears),
    collection: fragrances.filter((x) => statusById.get(x.id) === 'collection'),
  };
}

export function LibraryProvider({ children }: { children: ReactNode }) {
  const raw = useLiveQuery(
    () => Promise.all([db.fragrances.toArray(), db.holdings.toArray(), db.wears.toArray(), db.relations.toArray()]),
    [],
  );
  const lib = useMemo(() => (raw ? build(...raw) : undefined), [raw]);
  return <Ctx.Provider value={lib}>{children}</Ctx.Provider>;
}

/** undefined while IndexedDB is loading. */
export function useLibrary(): Library | undefined {
  return useContext(Ctx);
}

export function usePref<T>(key: string, fallback: T): [T, (v: T) => Promise<void>] {
  const row = useLiveQuery(() => db.meta.get(`pref:${key}`), [key]);
  // A change shows at once, before the database reports it back. Without this, a second change
  // made before the first one is read back is built on the old value and undoes the first.
  const [pending, setPending] = useState<{ v: T } | null>(null);
  const inflight = useRef(0);
  useEffect(() => {
    if (inflight.current === 0) setPending(null); // the database has caught up (or another tab wrote)
  }, [row]);
  const value = pending ? pending.v : row === undefined ? fallback : (row.value as T);
  const set = useCallback(
    async (v: T) => {
      setPending({ v });
      inflight.current++;
      try {
        await setMeta(`pref:${key}`, v);
      } catch (e) {
        setPending(null); // show what is really stored
        throw e;
      } finally {
        inflight.current--;
      }
    },
    [key],
  );
  return [value, set];
}

/** Today's local date; rolls over at midnight and when the app comes back to the foreground. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDate());
  useEffect(() => {
    const check = () => setToday(localDate());
    const now = new Date();
    const msToMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 500;
    const t = setTimeout(check, msToMidnight);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', check);
    };
  }, [today]);
  return today;
}

/** Day or night by the device's clock, updated when it changes and when the app comes back. */
export function useDayPart(): DayPart {
  const [part, setPart] = useState(() => dayPartOf());
  useEffect(() => {
    const check = () => setPart(dayPartOf());
    const t = setTimeout(check, msToNextDayPart() + 500);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', check);
    };
  }, [part]);
  return part;
}

export function useSeason(today: string): { season: Season; hemisphere: Hemisphere; setHemisphere: (h: Hemisphere) => Promise<void> } {
  const [hemisphere, setHemisphere] = usePref<Hemisphere>('hemisphere', 'north');
  return { season: seasonOf(today, hemisphere), hemisphere, setHemisphere };
}

export function startOfLocalDay(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).getTime();
}
