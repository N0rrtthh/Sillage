import { daysBetween, type DayPart } from './dates';
import { FAMILY_LABEL, OCCASION_LABEL, SEASON_LABEL } from './labels';
import type { Family, Fragrance, Occasion, Season, SuggestionEvent, Wear } from './types';

export interface Reason {
  text: string;
  /** positive reasons are shown on suggestion cards; negative ones explain low odds */
  weight: number;
}

export interface Scored {
  fragrance: Fragrance;
  score: number;
  reasons: Reason[];
  lastWorn: string | null;
  daysSinceWorn: number | null;
}

export interface ScoreContext {
  today: string;
  /** ms timestamp marking the start of today; suggestions from today don't penalise today's picks */
  startOfToday: number;
  season: Season;
  occasion: Occasion | null;
  /** day or night by the device's clock; leave it out to ignore the time */
  dayPart?: DayPart;
  /** Roulette's "any season" setting */
  ignoreSeason?: boolean;
  wearsByFragrance: ReadonlyMap<string, readonly Wear[]>;
  suggestionsByFragrance: ReadonlyMap<string, readonly SuggestionEvent[]>;
}

const DAY_MS = 86_400_000;

const NIGHT_OCCASIONS: readonly Occasion[] = ['evening', 'date', 'formal'];
const DAY_OCCASIONS: readonly Occasion[] = ['daily', 'work', 'casual', 'sport'];
const NIGHT_FAMILIES: readonly Family[] = ['amber', 'gourmand', 'leather', 'spicy'];
const DAY_FAMILIES: readonly Family[] = ['citrus', 'fresh', 'aquatic', 'green', 'aromatic'];

/**
 * How much a fragrance leans towards night (+1) or day (-1), from its occasions and
 * its family; 0 when they don't say or they balance out.
 */
export function nightLean(f: Fragrance): number {
  let night = f.occasions.filter((o) => NIGHT_OCCASIONS.includes(o)).length;
  let day = f.occasions.filter((o) => DAY_OCCASIONS.includes(o)).length;
  if (f.family && NIGHT_FAMILIES.includes(f.family)) night += 1;
  if (f.family && DAY_FAMILIES.includes(f.family)) day += 1;
  return night + day === 0 ? 0 : (night - day) / (night + day);
}

export function indexWears(wears: readonly Wear[]): Map<string, Wear[]> {
  const m = new Map<string, Wear[]>();
  for (const w of wears) {
    if (w.deleted_at) continue;
    const list = m.get(w.fragrance_id);
    if (list) list.push(w);
    else m.set(w.fragrance_id, [w]);
  }
  for (const list of m.values()) list.sort((a, b) => b.worn_on.localeCompare(a.worn_on));
  return m;
}

export function indexSuggestions(events: readonly SuggestionEvent[]): Map<string, SuggestionEvent[]> {
  const m = new Map<string, SuggestionEvent[]>();
  for (const e of events) {
    const list = m.get(e.fragrance_id);
    if (list) list.push(e);
    else m.set(e.fragrance_id, [e]);
  }
  return m;
}

/**
 * Score one fragrance for wearing today. Every term records a reason, so the
 * UI can say why something was suggested and nothing is a black box.
 */
export function scoreFragrance(f: Fragrance, ctx: ScoreContext): Scored {
  const reasons: Reason[] = [];
  let score = 0;
  const add = (weight: number, text: string | null) => {
    score += weight;
    if (text) reasons.push({ text, weight });
  };

  // Season
  if (ctx.ignoreSeason) add(0, null);
  else if (f.seasons.length === 0) add(0.5, null);
  else if (f.seasons.includes(ctx.season)) add(3, `Suits ${SEASON_LABEL[ctx.season].toLowerCase()}`);
  else add(-3, `Better in ${f.seasons.map((s) => SEASON_LABEL[s].toLowerCase()).join(' or ')}`);

  // Occasion
  if (ctx.occasion) {
    if (f.occasions.includes(ctx.occasion)) add(3, `Good for ${OCCASION_LABEL[ctx.occasion].toLowerCase()}`);
    else if (f.occasions.length > 0) add(-2, `Not usually for ${OCCASION_LABEL[ctx.occasion].toLowerCase()}`);
  }

  // Time of day, by the device's clock
  if (ctx.dayPart) {
    const lean = nightLean(f);
    const fits = ctx.dayPart === 'night' ? lean : -lean;
    if (fits >= 0.3) add(2 * fits, ctx.dayPart === 'night' ? 'Made for the evening' : 'Easy to wear by day');
    else if (fits <= -0.3) add(1.5 * fits, ctx.dayPart === 'night' ? 'More of a daytime scent' : 'Better saved for the evening');
  }

  // Your rating
  if (f.rating !== null) {
    add((f.rating - 3) * 1.2, f.rating >= 4 ? `You rated it ${f.rating}/5` : f.rating <= 2 ? `Rated ${f.rating}/5` : null);
  }

  // Rotation: recency of last wear and how often it was worn lately
  const wears = ctx.wearsByFragrance.get(f.id) ?? [];
  const lastWorn = wears[0]?.worn_on ?? null;
  const daysSinceWorn = lastWorn ? daysBetween(lastWorn, ctx.today) : null;
  if (daysSinceWorn === null) add(2.5, 'Not worn yet');
  else if (daysSinceWorn <= 0) add(-10, 'Worn today');
  else if (daysSinceWorn <= 2) add(-6, daysSinceWorn === 1 ? 'Worn yesterday' : 'Worn 2 days ago');
  else if (daysSinceWorn <= 6) add(-3, `Worn ${daysSinceWorn} days ago`);
  else add(Math.min(3, daysSinceWorn / 10), daysSinceWorn >= 21 ? `Not worn in ${daysSinceWorn} days` : null);

  const recent = wears.filter((w) => {
    const d = daysBetween(w.worn_on, ctx.today);
    return d >= 0 && d < 30;
  }).length;
  if (recent >= 2) add(-Math.min(4, 0.7 * recent), recent >= 3 ? `Worn ${recent} times this month` : null);

  // Suggestion fatigue: things you were shown or skipped on earlier days and
  // didn't wear count against tomorrow's suggestions.
  const events = ctx.suggestionsByFragrance.get(f.id) ?? [];
  let fatigue = 0;
  for (const e of events) {
    const at = Date.parse(e.at);
    if (at >= ctx.startOfToday || ctx.startOfToday - at > 3 * DAY_MS) continue;
    if (lastWorn && Date.parse(`${lastWorn}T23:59:59`) >= at) continue; // it was worn afterwards
    fatigue += e.outcome === 'skipped' ? 2.5 : e.outcome === 'shown' ? 1 : 0;
  }
  // Skips made today (e.g. "spin again") apply at once so roulette moves on.
  for (const e of events) {
    if (Date.parse(e.at) >= ctx.startOfToday && e.outcome === 'skipped') fatigue += 2.5;
  }
  if (fatigue > 0) add(-Math.min(6, fatigue), 'Suggested recently');

  return { fragrance: f, score, reasons, lastWorn, daysSinceWorn };
}

/**
 * Pick `n` fragrances for today. Greedy with a diversity penalty: once a family
 * is picked, others from that family lose points, so you get real alternatives.
 */
export function pickForToday(
  candidates: readonly Fragrance[],
  ctx: ScoreContext,
  n = 3,
  exclude: ReadonlySet<string> = new Set(),
): Scored[] {
  // "Suggest others" excludes what you passed on today, until everything has been passed on.
  const fresh = candidates.filter((f) => !exclude.has(f.id));
  const scored = (fresh.length > 0 ? fresh : candidates).map((f) => scoreFragrance(f, ctx));
  const notToday = scored.filter((s) => s.daysSinceWorn !== 0);
  const pool = notToday.length >= Math.min(n, scored.length) ? notToday : scored;
  const chosen: Scored[] = [];
  const usedFamilies = new Map<string, number>();
  const remaining = [...pool];
  while (chosen.length < n && remaining.length > 0) {
    let bestIdx = 0;
    let bestVal = -Infinity;
    remaining.forEach((s, i) => {
      const fam = s.fragrance.family ?? 'none';
      const val = s.score - 4 * (usedFamilies.get(fam) ?? 0);
      if (val > bestVal || (val === bestVal && s.fragrance.name < remaining[bestIdx]!.fragrance.name)) {
        bestVal = val;
        bestIdx = i;
      }
    });
    const [best] = remaining.splice(bestIdx, 1);
    if (!best) break;
    chosen.push(best);
    const fam = best.fragrance.family ?? 'none';
    usedFamilies.set(fam, (usedFamilies.get(fam) ?? 0) + 1);
  }
  return chosen;
}

/** Owned bottles not worn for `minDays` (or never), longest-neglected first. */
export function gatheringDust(
  candidates: readonly Fragrance[],
  wearsByFragrance: ReadonlyMap<string, readonly Wear[]>,
  today: string,
  minDays = 60,
  limit = 6,
): { fragrance: Fragrance; daysSinceWorn: number | null }[] {
  return candidates
    .map((f) => {
      const last = wearsByFragrance.get(f.id)?.[0]?.worn_on ?? null;
      return { fragrance: f, daysSinceWorn: last ? daysBetween(last, today) : null };
    })
    .filter((x) => x.daysSinceWorn === null || x.daysSinceWorn >= minDays)
    .sort((a, b) => (b.daysSinceWorn ?? Infinity) - (a.daysSinceWorn ?? Infinity) || a.fragrance.name.localeCompare(b.fragrance.name))
    .slice(0, limit);
}

export function allNotes(f: Fragrance): string[] {
  return [...new Set([...f.notes_top, ...f.notes_heart, ...f.notes_base].map((n) => n.trim().toLowerCase()).filter(Boolean))];
}

export interface TasteProfile {
  notes: Map<string, number>;
  families: Map<string, number>;
}

/**
 * What you like, learned from fragrances you own or owned: ratings count most,
 * then how often you've worn them in the last six months.
 */
export function tasteProfile(
  owned: readonly Fragrance[],
  wearsByFragrance: ReadonlyMap<string, readonly Wear[]>,
  today: string,
): TasteProfile {
  const notes = new Map<string, number>();
  const families = new Map<string, number>();
  for (const f of owned) {
    const recentWears = (wearsByFragrance.get(f.id) ?? []).filter((w) => {
      const d = daysBetween(w.worn_on, today);
      return d >= 0 && d <= 180;
    }).length;
    const weight = (f.rating !== null ? f.rating - 2.5 : 0.5) + 0.3 * recentWears;
    if (weight <= 0) continue;
    for (const n of allNotes(f)) notes.set(n, (notes.get(n) ?? 0) + weight);
    if (f.family) families.set(f.family, (families.get(f.family) ?? 0) + weight);
  }
  return { notes, families };
}

export interface WishlistMatch {
  fragrance: Fragrance;
  affinity: number;
  sharedNotes: string[];
  reason: string;
}

export function wishlistMatches(wishlist: readonly Fragrance[], profile: TasteProfile, limit = 5): WishlistMatch[] {
  const out: WishlistMatch[] = [];
  for (const f of wishlist) {
    const notes = allNotes(f);
    const shared = notes
      .filter((n) => (profile.notes.get(n) ?? 0) > 0)
      .sort((a, b) => (profile.notes.get(b) ?? 0) - (profile.notes.get(a) ?? 0));
    const noteScore = shared.reduce((s, n) => s + (profile.notes.get(n) ?? 0), 0) / Math.sqrt(Math.max(1, notes.length));
    const famScore = f.family ? (profile.families.get(f.family) ?? 0) * 0.5 : 0;
    const affinity = noteScore + famScore;
    if (affinity <= 0) continue;
    const reason =
      shared.length > 0
        ? `Shares ${shared.slice(0, 3).join(', ')} with scents you love`
        : `You often reach for ${FAMILY_LABEL[f.family!].toLowerCase()} scents`;
    out.push({ fragrance: f, affinity, sharedNotes: shared, reason });
  }
  return out.sort((a, b) => b.affinity - a.affinity || a.fragrance.name.localeCompare(b.fragrance.name)).slice(0, limit);
}
