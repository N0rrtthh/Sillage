/**
 * Your own perfume database: the `perfumes` table in the Sillage Supabase project, filled once
 * from the Kaggle dataset "Fragrantica Perfumes" (ledecanteur/fragrantica-perfumes).
 *
 * Searching reads the table straight from Supabase's REST API with the publishable key. It needs
 * no sign-in and no server of its own (the table must allow `select` for `anon`). A perfume that
 * isn't in the table is added by hand.
 */
import { normalize } from '../domain/search';
import { supabaseKey, supabaseUrl } from '../sync/config';
import { CatalogError, cleanProductName, concentrationFrom, familyFromAccords, type CatalogItem } from './catalog';

export interface PerfumeDbConfig {
  url: string;
  key: string;
}
/**
 * Where the perfumes table (and the photo-proxy function) live: the sync project unless
 * VITE_PERFUME_DB_URL / VITE_PERFUME_DB_KEY name another one.
 */
const dbUrl = (import.meta.env.VITE_PERFUME_DB_URL as string | undefined) || supabaseUrl;
const dbKey = (import.meta.env.VITE_PERFUME_DB_KEY as string | undefined) || supabaseKey;
export const perfumeDbConfig: PerfumeDbConfig | null = dbUrl && dbKey ? { url: dbUrl.replace(/\/+$/, ''), key: dbKey } : null;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const httpsOrNull = (v: unknown): string | null => {
  const s = str(v).replace(/^http:\/\//, 'https://');
  return /^https:\/\/\S+$/.test(s) ? s : null;
};
const notes = (v: unknown): string[] =>
  Array.isArray(v)
    ? [...new Set(v.map((x) => str(isObj(x) ? x.name : x).toLowerCase()).filter((x) => x && x.length <= 60))].slice(0, 30)
    : [];

/** Fragrantica titles often end in the house and audience: "Sauvage Dior for men". */
export function cleanFragranticaName(name: string, brand: string): string {
  let n = name.replace(/\s+for\s+(women\s+and\s+men|men\s+and\s+women|women|men)\s*$/i, '').trim();
  if (brand) {
    const b = normalize(brand);
    const words = n.split(/\s+/);
    for (let cut = 1; cut <= Math.min(4, words.length - 1); cut++) {
      if (normalize(words.slice(-cut).join(' ')) === b) {
        n = words.slice(0, -cut).join(' ');
        break;
      }
    }
  }
  return cleanProductName(n, brand);
}

/** "Sauvage by Dior is a Aromatic Fougere fragrance for men." → aromatic (→ fresh) */
function familyFromDescription(description: string) {
  const m = /\bis an? ([a-z][a-z\s-]{2,40}?) fragrance\b/i.exec(description);
  return m ? familyFromAccords(m[1]!.toLowerCase().split(/\s+/)) : null;
}

export function parsePerfumeRows(json: unknown): CatalogItem[] {
  if (!Array.isArray(json)) throw new CatalogError('Your perfume database sent an unexpected reply.');
  return json.filter(isObj).flatMap((p, i): CatalogItem[] => {
    const brand = str(p.brand);
    const rawName = str(p.name);
    if (!rawName) return [];
    const description = str(p.description);
    const year = Number(p.release_year);
    const image = httpsOrNull(p.image_url);
    return [
      {
        key: `pdb:${str(p.id) || str(p.perfume_url) || i}`,
        provider: 'pdb',
        name: cleanFragranticaName(rawName, brand),
        house: brand,
        concentration: concentrationFrom(`${rawName} ${description.slice(0, 200)}`),
        family: familyFromDescription(description),
        release_year: Number.isInteger(year) && year >= 1700 && year <= 2100 ? year : null,
        notes_top: notes(p.notes_top),
        notes_heart: notes(p.notes_middle ?? p.notes_heart),
        notes_base: notes(p.notes_base),
        seasons: [],
        occasions: [],
        image,
        thumb: image,
        credit: 'Fragrantica, via your perfume database',
        source: httpsOrNull(p.perfume_url),
      },
    ];
  });
}

/**
 * Every typed word must appear in the name or the brand. PostgREST filter syntax reserves
 * , . : ( ) * " and \ so those become spaces; ilike is case-insensitive.
 */
export function perfumeSearchUrl(base: string, query: string, limit = 12): string | null {
  const words = query
    .replace(/[,.:()*"\\%]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .slice(0, 5);
  if (words.length === 0) return null;
  const conds = words.map((w) => `or(name.ilike.*${w}*,brand.ilike.*${w}*)`).join(',');
  const params = new URLSearchParams({ select: '*', and: `(${conds})`, limit: String(limit), order: 'votes.desc.nullslast' });
  return `${base.replace(/\/+$/, '')}/rest/v1/perfumes?${params}`;
}

export async function searchPerfumeDb(query: string, cfg: PerfumeDbConfig, signal?: AbortSignal): Promise<CatalogItem[]> {
  const url = perfumeSearchUrl(cfg.url, query);
  if (!url) return [];
  let res: Response;
  try {
    // the publishable key goes in `apikey` only: Supabase rejects non-JWT bearer tokens
    res = await fetch(url, { headers: { apikey: cfg.key, Accept: 'application/json' }, signal, credentials: 'omit' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new CatalogError('Couldn’t reach your perfume database. Check your connection.');
  }
  if (res.status === 404) throw new CatalogError('Your perfume database has no “perfumes” table yet.');
  if (res.status === 401 || res.status === 403) throw new CatalogError('Your perfume database refused the search (check its read policy).');
  if (!res.ok) throw new CatalogError(`Your perfume database search failed (${res.status}).`);
  return parsePerfumeRows(await res.json());
}

/** For suggest(): your table as a source, when this build can reach it. */
export const perfumeDbSource = perfumeDbConfig
  ? { search: (q: string, signal?: AbortSignal) => searchPerfumeDb(q, perfumeDbConfig!, signal) }
  : null;
