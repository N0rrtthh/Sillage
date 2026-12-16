/**
 * Looking fragrances up, for name suggestions while typing and for photos. The one source is your
 * perfume database (perfumeDb.ts): the Supabase table your PerfumAPI scraper fills. This file holds
 * the shared item shape, name clean-up and ranking.
 */
import { normalize } from '../domain/search';
import type { Concentration, Family, Occasion, Season } from '../domain/types';

export interface CatalogItem {
  /** stable within one result list */
  key: string;
  provider: 'pdb';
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
}

export interface PerfumeSource {
  search: (q: string, signal?: AbortSignal) => Promise<CatalogItem[]>;
}

/**
 * Searches your perfume database: best matches first, duplicates (the same perfume scraped twice)
 * removed. With no database configured there is nothing to search. Errors are thrown, so the
 * caller can say what went wrong.
 */
export async function suggest(query: string, opts: { perfumeDb: PerfumeSource | null; signal?: AbortSignal }): Promise<Suggestions> {
  const q = query.trim();
  if (normalize(q).length < 3 || !opts.perfumeDb) return { items: [] };
  const found = await opts.perfumeDb.search(q, opts.signal);
  const ranked = found
    .map((item, i) => ({ item, score: matchScore(item, q), i }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i); // ties keep the database's order (most voted)
  const items: CatalogItem[] = [];
  const seen = new Set<string>();
  for (const { item } of ranked) {
    const k = `${normalize(item.house)}|${normalize(item.name)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push(item);
  }
  return { items: items.slice(0, 10) };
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
