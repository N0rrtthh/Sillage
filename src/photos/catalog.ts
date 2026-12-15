/**
 * Looking fragrances up online, for name suggestions while typing and for photos.
 *
 * - Open Beauty Facts: an open product database (photos CC BY-SA 3.0). Free, no key, and it
 *   allows browser requests. Good for mainstream bottles, thin for niche houses.
 * - Fragella: a commercial fragrance API (100k+ fragrances, notes, bottle images) with fuzzy
 *   search. Needs the user's own API key, kept on their device. It allows browser requests, so
 *   no server is involved.
 *
 * Fragrantica isn't used: it has no API and its terms forbid scraping.
 */
import { normalize } from '../domain/search';
import type { Concentration, Family, Occasion, Season } from '../domain/types';

export interface CatalogItem {
  /** stable within one result list */
  key: string;
  provider: 'fragella' | 'obf';
  name: string;
  house: string;
  concentration: Concentration | null;
  family: Family | null;
  release_year: number | null;
  notes_top: string[];
  notes_heart: string[];
  notes_base: string[];
  seasons: Season[];
  occasions: Occasion[];
  /** best available image, or null */
  image: string | null;
  /** a smaller image for result lists */
  thumb: string | null;
  /** attribution to store with a photo taken from here */
  credit: string;
  /** page to link the credit to (https), if any */
  source: string | null;
}

export class CatalogError extends Error {
  override name = 'CatalogError';
}

// ------------------------------------------------------------------ mapping helpers

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const httpsOrNull = (v: unknown): string | null => {
  const s = str(v);
  return /^https:\/\/\S+$/.test(s) ? s : null;
};

/** Concentration from a type field or a product title ("… Eau de Parfum 100ml"). */
export function concentrationFrom(text: string): Concentration | null {
  const t = normalize(text);
  if (/\bextrait\b/.test(t)) return 'extrait';
  if (/\beau de parfum\b|\bedp\b/.test(t)) return 'edp';
  if (/\beau de toilette\b|\bedt\b/.test(t)) return 'edt';
  if (/\beau de cologne\b|\bcologne\b|\bedc\b/.test(t)) return 'edc';
  if (/\b(perfume|parfum) oil\b|\boil\b/.test(t)) return 'oil';
  if (/\bparfum\b|\bperfume\b/.test(t)) return 'parfum';
  return null;
}

const ACCORD_FAMILY: [RegExp, Family][] = [
  [/leather|suede/, 'leather'],
  [/gourmand|vanilla|sweet|caramel|chocolate|coffee|honey/, 'gourmand'],
  [/amber|balsamic|resin|oud|incense/, 'amber'],
  [/chypre|mossy|oakmoss/, 'chypre'],
  [/aquatic|marine|ozonic|salty/, 'aquatic'],
  [/citrus/, 'citrus'],
  [/fruity|tropical/, 'fruity'],
  [/green|herbal/, 'green'],
  [/aromatic|lavender/, 'aromatic'],
  [/spicy/, 'spicy'],
  [/musky|musk|powdery/, 'musky'],
  [/floral|rose|tuberose|iris|violet|jasmine|white flower/, 'floral'],
  [/woody|wood|vetiver|sandal|cedar|earthy|patchouli/, 'woody'],
  [/fresh/, 'fresh'],
];

export function familyFromAccords(accords: readonly string[]): Family | null {
  for (const a of accords) {
    const t = a.toLowerCase();
    for (const [re, fam] of ACCORD_FAMILY) if (re.test(t)) return fam;
  }
  return null;
}

/** Ranking lists look like [{ name: 'spring', score: 2.3 }]; keep the clearly favoured ones. */
function ranked(list: unknown): { name: string; score: number }[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter(isObj)
    .map((o) => {
      const name = str(o.name).toLowerCase();
      const num = Object.entries(o).find(([k, v]) => k !== 'name' && typeof v === 'number')?.[1] as number | undefined;
      return { name, score: num ?? 0 };
    })
    .filter((r) => r.name);
}
function favoured<T extends string>(list: unknown, map: Record<string, T>): T[] {
  const r = ranked(list);
  const max = Math.max(0, ...r.map((x) => x.score));
  if (max <= 0) return [];
  const out: T[] = [];
  for (const x of r) {
    const v = map[x.name];
    if (v && x.score >= max * 0.6 && !out.includes(v)) out.push(v);
  }
  return out;
}
const SEASON_MAP: Record<string, Season> = { spring: 'spring', summer: 'summer', fall: 'autumn', autumn: 'autumn', winter: 'winter' };
const OCCASION_MAP: Record<string, Occasion> = {
  professional: 'work',
  work: 'work',
  office: 'work',
  casual: 'casual',
  daily: 'daily',
  'night out': 'evening',
  evening: 'evening',
  date: 'date',
  formal: 'formal',
  sport: 'sport',
};

const noteNames = (v: unknown): string[] =>
  Array.isArray(v)
    ? [...new Set(v.map((n) => (isObj(n) ? str(n.name) : str(n)).toLowerCase()).filter((s) => s && s.length <= 60))].slice(0, 40)
    : [];

/** "Hermès Terre d'Hermès - Eau de Parfum   100ml" → "Terre d'Hermès - Eau de Parfum" (size gone, house prefix gone). */
export function cleanProductName(name: string, house: string): string {
  let n = name.replace(/&quot;|&#39;/g, (m) => (m === '&quot;' ? '"' : "'"));
  n = n.replace(/\b\d+(?:[.,]\d+)?\s?(ml|fl\.?\s?oz|oz)\b/gi, '');
  n = n.replace(/\s{2,}/g, ' ').trim();
  if (house && normalize(n).startsWith(normalize(house) + ' ')) n = n.slice(house.length).trim();
  // a trailing concentration goes in its own field ("Le Parfum" as a name stays: it isn't trailing a separator)
  const stripped = n.replace(
    /(?:\s*[-–·,]\s*|\s+)(?:eau de (?:parfum|toilette|cologne)|extrait(?: de parfum)?|edp|edt|edc)(?:\s+spray)?$/i,
    '',
  );
  if (stripped.trim()) n = stripped;
  n = n.replace(/^[-–·\s]+|[-–·\s]+$/g, '').trim() || name.trim();
  return n === n.toLowerCase() && /[a-z]/i.test(n) ? titleCase(n) : n;
}

const PARTICLES = new Set([
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'of',
  'the',
  'and',
  'et',
  'di',
  'del',
  'della',
  'a',
  'à',
  'en',
  'pour',
  'by',
]);
/** "bleu de chanel" → "Bleu de Chanel", for catalogue entries typed in lower case. */
export function titleCase(s: string): string {
  return s
    .split(' ')
    .map((w, i) => {
      if (i > 0 && PARTICLES.has(w)) return w;
      const m = /^(d'|l'|d’|l’)(.+)$/.exec(w);
      if (m) return (i === 0 ? m[1]!.toUpperCase() : m[1]!) + m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

// ------------------------------------------------------------------ Open Beauty Facts

const OBF = 'https://world.openbeautyfacts.org';
const OBF_CREDIT = 'Open Beauty Facts contributors, CC BY-SA 3.0';
const PERFUME_WORDS = /perfum|parfum|fragranc|toilette|cologne|eau-de|extrait|profumo/i;
const GENERIC_CATEGORY = /^[a-z]{2}:(non-food-products|open-beauty-facts|beauty|cosmetics|cosmetic|beaute|beauté)$/i;

/**
 * Open Beauty Facts holds every kind of cosmetic, so a search for "Shalimar" also finds a coconut
 * oil and one for "Sauvage" finds shower gels. Keep products that are categorised as perfume or
 * named like one, plus uncategorised ones (many real perfumes have no category yet).
 */
export function looksLikePerfume(name: string, categories: unknown): boolean {
  const tags = Array.isArray(categories) ? categories.filter((c): c is string => typeof c === 'string') : [];
  if (tags.some((t) => PERFUME_WORDS.test(t)) || PERFUME_WORDS.test(name)) return true;
  return tags.every((t) => GENERIC_CATEGORY.test(t));
}

export function parseOpenBeautyFacts(json: unknown): CatalogItem[] {
  if (!isObj(json) || !Array.isArray(json.products)) throw new CatalogError('Open Beauty Facts sent an unexpected reply.');
  const out: CatalogItem[] = [];
  for (const p of json.products) {
    if (!isObj(p)) continue;
    const rawName = str(p.product_name);
    if (!rawName || !looksLikePerfume(rawName, p.categories_tags)) continue;
    const house = str(p.brands).split(',')[0]!.trim();
    const front = httpsOrNull(p.image_front_url);
    const code = str(p.code);
    out.push({
      key: `obf:${code || out.length}`,
      provider: 'obf',
      name: cleanProductName(rawName, house),
      house,
      concentration: concentrationFrom(rawName),
      family: null,
      release_year: null,
      notes_top: [],
      notes_heart: [],
      notes_base: [],
      seasons: [],
      occasions: [],
      // ".400.jpg" is the display size; ".full.jpg" is the original upload
      image: front ? front.replace(/\.\d+\.jpg$/, '.full.jpg') : null,
      thumb: httpsOrNull(p.image_front_small_url) ?? front,
      credit: OBF_CREDIT,
      source: /^\d{4,20}$/.test(code) ? `${OBF}/product/${code}` : null,
    });
  }
  return out;
}

export async function searchOpenBeautyFacts(query: string, signal?: AbortSignal): Promise<CatalogItem[]> {
  const url = new URL('/cgi/search.pl', OBF);
  url.search = new URLSearchParams({
    search_terms: query,
    search_simple: '1',
    json: '1',
    page_size: '12',
    fields: 'code,product_name,brands,categories_tags,image_front_url,image_front_small_url',
  }).toString();
  const res = await request(url.href, {}, signal);
  return parseOpenBeautyFacts(await res.json());
}

// ------------------------------------------------------------------ Fragella

const FRAGELLA = 'https://api.fragella.com/api/v1/fragrances';

export function parseFragella(json: unknown): CatalogItem[] {
  if (!Array.isArray(json)) throw new CatalogError('Fragella sent an unexpected reply.');
  return json.filter(isObj).flatMap((f, i): CatalogItem[] => {
    const house = str(f.Brand);
    const name = str(f.Name);
    if (!name) return [];
    const notes = isObj(f.Notes) ? f.Notes : {};
    const year = Number(str(f.Year));
    const accords = Array.isArray(f['Main Accords']) ? f['Main Accords'].map(str) : [];
    const image = httpsOrNull(f['Image URL']);
    return [
      {
        key: `fragella:${str(f._id) || i}`,
        provider: 'fragella',
        name: cleanProductName(name, house),
        house,
        concentration: concentrationFrom(str(f.OilType)),
        family: familyFromAccords(accords),
        release_year: Number.isInteger(year) && year >= 1700 && year <= 2100 ? year : null,
        notes_top: noteNames(notes.Top),
        notes_heart: noteNames(notes.Middle ?? notes.Heart),
        notes_base: noteNames(notes.Base),
        seasons: favoured(f['Season Ranking'], SEASON_MAP),
        occasions: favoured(f['Occasion Ranking'], OCCASION_MAP),
        image,
        thumb: image,
        credit: 'Fragella',
        source: null,
      },
    ];
  });
}

export async function searchFragella(query: string, apiKey: string, signal?: AbortSignal): Promise<CatalogItem[]> {
  const url = `${FRAGELLA}?${new URLSearchParams({ search: query, limit: '8' })}`;
  const res = await request(url, { headers: { 'x-api-key': apiKey } }, signal, {
    401: 'Fragella didn’t accept your API key. Check it in Settings.',
    403: 'Fragella didn’t accept your API key. Check it in Settings.',
    429: 'You’ve used up your Fragella requests for now.',
  });
  return parseFragella(await res.json());
}

// ------------------------------------------------------------------ both

async function request(url: string, init: RequestInit, signal?: AbortSignal, statusText: Record<number, string> = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal, credentials: 'omit' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new CatalogError('Couldn’t reach the fragrance lookup. Check your connection.');
  }
  if (!res.ok) throw new CatalogError(statusText[res.status] ?? `The fragrance lookup failed (${res.status}).`);
  return res;
}

/** How well a result matches what was typed: every typed word should appear in name + house. */
export function matchScore(item: Pick<CatalogItem, 'name' | 'house'>, query: string): number {
  const q = normalize(query).split(' ').filter(Boolean);
  if (q.length === 0) return 0;
  const name = normalize(item.name);
  const hay = `${name} ${normalize(item.house)}`;
  let score = 0;
  for (const t of q) {
    if (hay.split(' ').some((w) => w.startsWith(t))) score += 2;
    else if (hay.includes(t)) score += 1;
    else return 0;
  }
  if (name.startsWith(q[0]!)) score += 1;
  return score;
}

export interface Suggestions {
  items: CatalogItem[];
  /** problems with one source that didn't stop the other */
  warnings: string[];
}

/** Searches every available source at once; Fragella's richer results first, duplicates removed. */
export async function suggest(query: string, opts: { fragellaKey?: string | null; signal?: AbortSignal } = {}): Promise<Suggestions> {
  const q = query.trim();
  if (normalize(q).length < 3) return { items: [], warnings: [] };
  const jobs: Promise<CatalogItem[]>[] = [];
  if (opts.fragellaKey) jobs.push(searchFragella(q, opts.fragellaKey, opts.signal));
  jobs.push(searchOpenBeautyFacts(q, opts.signal));
  const settled = await Promise.allSettled(jobs);
  const items: CatalogItem[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const s of settled) {
    if (s.status === 'rejected') {
      if (s.reason instanceof DOMException && s.reason.name === 'AbortError') throw s.reason;
      warnings.push(s.reason instanceof Error ? s.reason.message : String(s.reason));
      continue;
    }
    const ranked = s.value
      .map((item) => ({ item, score: matchScore(item, q) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    for (const { item } of ranked) {
      const k = `${normalize(item.house)}|${normalize(item.name)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(item);
    }
  }
  if (items.length === 0 && warnings.length === settled.length) throw new CatalogError(warnings[0]!);
  return { items: items.slice(0, 10), warnings };
}

/**
 * Picks the photo to use for a fragrance automatically (like a video player fetching subtitles):
 * the first result that has an image and clearly is this fragrance.
 */
export function bestPhotoMatch(items: readonly CatalogItem[], name: string, house: string): CatalogItem | null {
  const n = normalize(name);
  const h = normalize(house);
  for (const it of items) {
    if (!it.image) continue;
    const itName = normalize(it.name);
    const itHouse = normalize(it.house);
    const nameOk = itName === n || itName.startsWith(`${n} `) || n.startsWith(`${itName} `) || matchScore(it, name) > 0;
    const houseOk = !h || !itHouse || itHouse.includes(h) || h.includes(itHouse);
    if (nameOk && houseOk && normalize(`${it.name} ${it.house}`).includes(n.split(' ')[0]!)) return it;
  }
  return null;
}
