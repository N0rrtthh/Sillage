/**
 * Your own perfume database: the `perfumes` table in the Sillage Supabase project, filled by
 * PerfumAPI (a scraper on Render).
 *
 * - Searching reads the table straight from Supabase's REST API with the publishable key. It's
 *   fast, never sleeps, and needs no sign-in (the table must allow `select` for `anon`).
 * - A perfume that isn't there yet can be fetched through PerfumAPI, which needs a signed-in
 *   user's access token. The free Render server sleeps after 15 idle minutes and takes about a
 *   minute to wake, so callers get progress stages.
 * - PerfumAPI can't scrape by name: `/scrape` takes only a count. So a missing perfume is fetched
 *   by its Fragrantica link (`/scrape/url`, exact) or by its house (`/scrape/brand`, the house's
 *   first N perfumes).
 */
import { normalize } from '../domain/search';
import { isNative } from '../platform';
import { supabaseKey, supabaseUrl } from '../sync/config';
import { CatalogError, cleanProductName, concentrationFrom, familyFromAccords, type CatalogItem } from './catalog';

export const PERFUME_API_URL = (
  (import.meta.env.VITE_PERFUME_API_URL as string | undefined) || 'https://perfumeapi-sillage.onrender.com'
).replace(/\/+$/, '');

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

export interface PerfumeDetails {
  rating: number | null;
  votes: number | null;
  gender: string | null;
  longevity: string | null;
  sillage: string | null;
}
export type PerfumeItem = CatalogItem & { details: PerfumeDetails };

export function parsePerfumeRows(json: unknown): PerfumeItem[] {
  if (!Array.isArray(json)) throw new CatalogError('Your perfume database sent an unexpected reply.');
  return json.filter(isObj).flatMap((p, i): PerfumeItem[] => {
    const brand = str(p.brand);
    const rawName = str(p.name);
    if (!rawName) return [];
    const description = str(p.description);
    const year = Number(p.release_year);
    const image = httpsOrNull(p.image_url);
    const rating = typeof p.rating === 'number' && Number.isFinite(p.rating) ? p.rating : null;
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
        details: {
          rating,
          votes: typeof p.votes === 'number' ? p.votes : null,
          gender: str(p.gender) || null,
          longevity: str(p.longevity) || null,
          sillage: str(p.sillage) || null,
        },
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

export async function searchPerfumeDb(query: string, cfg: PerfumeDbConfig, signal?: AbortSignal): Promise<PerfumeItem[]> {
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

// ------------------------------------------------------------------ fetching new perfumes

export type FetchStage = 'waking' | 'scraping';

export class ScrapeError extends Error {
  override name = 'ScrapeError';
}

const FRAGRANTICA_PAGE = /^https:\/\/(www\.)?fragrantica\.[a-z.]{2,10}\/perfume\/[^/\s]+\/[^/\s]+\.html(\?\S*)?$/i;
export const isFragranticaPage = (url: string) => FRAGRANTICA_PAGE.test(url.trim());

interface HttpReply {
  status: number;
  data: unknown;
}

/** POST/GET JSON. The Android app uses native HTTP, which isn't bound by the server's CORS list. */
async function http(
  method: 'GET' | 'POST',
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<HttpReply> {
  if (isNative) {
    const { nativeJson } = await import('../native/http');
    return nativeJson(method, url, headers, body, timeoutMs, signal);
  }
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctl.abort(new DOMException('timeout', 'TimeoutError')), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
      credentials: 'omit',
    });
    const text = await res.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // not JSON: keep the text for the error message
    }
    return { status: res.status, data };
  } catch (e) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (ctl.signal.aborted) throw new ScrapeError('The perfume server took too long to answer. Try again in a minute.');
    void e;
    throw new ScrapeError(
      navigator.onLine
        ? isNative
          ? 'Couldn’t reach your perfume server.'
          : 'Couldn’t reach your perfume server. If it’s running, it must allow this website (CORS) for the browser to use it.'
        : 'You’re offline.',
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Makes sure the server is up, reporting "waking" if it doesn't answer within a few seconds. */
export async function wakePerfumeApi(onStage: (s: FetchStage) => void, signal?: AbortSignal, base = PERFUME_API_URL): Promise<void> {
  let woke = false;
  const slow = setTimeout(() => {
    woke = true;
    onStage('waking');
  }, 2500);
  try {
    const r = await http('GET', `${base}/health`, {}, undefined, 90_000, signal);
    if (r.status >= 500 && !woke) onStage('waking');
    if (r.status >= 400 && r.status !== 503) throw new ScrapeError(`Your perfume server isn’t healthy (${r.status}).`);
  } finally {
    clearTimeout(slow);
  }
}

function detail(data: unknown): string {
  if (isObj(data)) {
    if (typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data.detail))
      return data.detail
        .map((d) => (isObj(d) ? str(d.msg) : ''))
        .filter(Boolean)
        .join('; ');
    if (typeof data.message === 'string') return data.message;
  }
  return typeof data === 'string' ? data.slice(0, 200) : '';
}

async function scrape(
  path: string,
  body: unknown,
  token: string,
  onStage: (s: FetchStage) => void,
  timeoutMs: number,
  signal?: AbortSignal,
  base = PERFUME_API_URL,
): Promise<PerfumeItem[]> {
  await wakePerfumeApi(onStage, signal, base);
  onStage('scraping');
  const r = await http('POST', `${base}${path}`, { Authorization: `Bearer ${token}`, Accept: 'application/json' }, body, timeoutMs, signal);
  if (r.status === 401 || r.status === 403)
    throw new ScrapeError('Your perfume server didn’t accept your sign-in. Sign out and in again, then retry.');
  if (r.status === 422) throw new ScrapeError(detail(r.data) || 'Your perfume server didn’t accept that request.');
  if (r.status < 200 || r.status >= 300) {
    const why = detail(r.data);
    throw new ScrapeError(`Your perfume server couldn’t fetch it (${r.status})${why ? `: ${why}` : '.'}`);
  }
  if (!isObj(r.data)) throw new ScrapeError('Your perfume server sent an unexpected reply.');
  const rows = Array.isArray(r.data.perfumes) ? parsePerfumeRows(r.data.perfumes) : [];
  // PerfumAPI answers 200 with status "error" or "warning" and no perfumes when its scrape fails: say why
  if (rows.length === 0 && str(r.data.status) && !/^(ok|success|completed?)$/i.test(str(r.data.status))) {
    throw new ScrapeError(`Your perfume server couldn’t scrape it: ${str(r.data.message) || str(r.data.status)}`);
  }
  return rows;
}

/** Fetches one perfume by its Fragrantica page (exact, and the quickest). */
export function scrapeByUrl(perfumeUrl: string, token: string, onStage: (s: FetchStage) => void, signal?: AbortSignal, base?: string) {
  const url = perfumeUrl.trim();
  if (!isFragranticaPage(url)) {
    return Promise.reject(
      new ScrapeError('That isn’t a Fragrantica perfume page. It looks like https://www.fragrantica.com/perfume/House/Name-12345.html'),
    );
  }
  return scrape('/scrape/url', { perfume_url: url }, token, onStage, 120_000, signal, base);
}

/** Fetches a house's first perfumes; slower (several seconds each), but needs no link. */
export function scrapeBrand(
  brand: string,
  limit: number,
  token: string,
  onStage: (s: FetchStage) => void,
  signal?: AbortSignal,
  base?: string,
) {
  const name = brand.trim();
  if (!name) return Promise.reject(new ScrapeError('Type the house first.'));
  const n = Math.min(Math.max(Math.round(limit), 1), 20);
  return scrape('/scrape/brand', { brand_name: name, limit: n }, token, onStage, 60_000 + n * 15_000, signal, base);
}
