import { scoreFragrance, type ScoreContext, type Scored } from './recommend';
import type { Fragrance, HoldingFormat, Season } from './types';

export interface RouletteOptions {
  /** 'current' uses today's season, 'any' ignores season entirely */
  season: Season | 'current' | 'any';
  /** Leave out anything worn within this many days (0 = allow everything) */
  excludeWornWithinDays: number;
  formats: readonly HoldingFormat[];
  /** Only fragrances tagged for the chosen occasion (untagged ones stay in). */
  occasionStrict: boolean;
  /** Higher = flatter odds, more surprise. */
  temperature: number;
}

export const DEFAULT_ROULETTE: RouletteOptions = {
  season: 'current',
  excludeWornWithinDays: 3,
  formats: ['bottle', 'travel', 'decant', 'sample'],
  occasionStrict: false,
  temperature: 3,
};

export interface Odds {
  scored: Scored;
  probability: number;
}

/** Mulberry32: small, fast, seedable; tests pass a seed, the app passes Math.random. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Candidates and their odds. Everything eligible keeps a real chance; better
 * matches (season, rating, not worn lately, not just skipped) are likelier.
 */
export function rouletteOdds(
  collection: readonly Fragrance[],
  formatsById: ReadonlyMap<string, ReadonlySet<HoldingFormat>>,
  ctx: ScoreContext,
  opts: RouletteOptions,
): Odds[] {
  const season = opts.season === 'current' ? ctx.season : opts.season;
  const eligible = collection.filter((f) => {
    const formats = formatsById.get(f.id);
    if (!formats || ![...formats].some((x) => opts.formats.includes(x))) return false;
    if (season !== 'any' && f.seasons.length > 0 && !f.seasons.includes(season)) return false;
    if (opts.occasionStrict && ctx.occasion && f.occasions.length > 0 && !f.occasions.includes(ctx.occasion)) return false;
    return true;
  });
  const scored = eligible
    .map((f) => scoreFragrance(f, season === 'any' ? { ...ctx, ignoreSeason: true } : { ...ctx, season }))
    .filter((s) => opts.excludeWornWithinDays <= 0 || s.daysSinceWorn === null || s.daysSinceWorn >= opts.excludeWornWithinDays);
  if (scored.length === 0) return [];
  const max = Math.max(...scored.map((s) => s.score));
  const t = Math.max(0.5, opts.temperature);
  const weights = scored.map((s) => Math.exp((s.score - max) / t));
  const total = weights.reduce((a, b) => a + b, 0);
  return scored
    .map((s, i) => ({ scored: s, probability: weights[i]! / total }))
    .sort((a, b) => b.probability - a.probability || a.scored.fragrance.name.localeCompare(b.scored.fragrance.name));
}

export function spin(odds: readonly Odds[], rand: () => number): Odds | null {
  if (odds.length === 0) return null;
  let r = rand();
  for (const o of odds) {
    r -= o.probability;
    if (r < 0) return o;
  }
  return odds[odds.length - 1]!;
}
