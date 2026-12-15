import { describe, expect, it } from 'vitest';
import {
  gatheringDust,
  indexSuggestions,
  indexWears,
  pickForToday,
  scoreFragrance,
  tasteProfile,
  wishlistMatches,
  type ScoreContext,
} from '../../src/domain/recommend';
import { DEFAULT_ROULETTE, rouletteOdds, seededRandom, spin } from '../../src/domain/roulette';
import type { Fragrance, HoldingFormat, SuggestionEvent, Wear } from '../../src/domain/types';
import { fragrance, wear } from './fixtures';

const TODAY = '2026-12-15';
const START = new Date(2026, 11, 15).getTime();

function ctx(wears: Wear[] = [], events: SuggestionEvent[] = [], extra: Partial<ScoreContext> = {}): ScoreContext {
  return {
    today: TODAY,
    startOfToday: START,
    season: 'winter',
    occasion: null,
    wearsByFragrance: indexWears(wears),
    suggestionsByFragrance: indexSuggestions(events),
    ...extra,
  };
}

describe('scoring', () => {
  it('prefers in-season, highly rated, rested fragrances and explains why', () => {
    const winter = fragrance({ name: 'Winter', seasons: ['winter'], rating: 5 });
    const summer = fragrance({ name: 'Summer', seasons: ['summer'], rating: 5 });
    const a = scoreFragrance(winter, ctx());
    const b = scoreFragrance(summer, ctx());
    expect(a.score).toBeGreaterThan(b.score);
    expect(a.reasons.map((r) => r.text)).toEqual(expect.arrayContaining(['Suits winter', 'You rated it 5/5', 'Not worn yet']));
  });

  it('penalises recent wears heavily and long rests mildly positively', () => {
    const f = fragrance();
    const today = scoreFragrance(f, ctx([wear(f.id, TODAY)]));
    const yesterday = scoreFragrance(f, ctx([wear(f.id, '2026-12-14')]));
    const month = scoreFragrance(f, ctx([wear(f.id, '2026-11-01')]));
    expect(today.score).toBeLessThan(yesterday.score);
    expect(yesterday.score).toBeLessThan(month.score);
    expect(month.reasons.some((r) => r.text === 'Not worn in 44 days')).toBe(true);
  });

  it('matches the requested occasion', () => {
    const work = fragrance({ occasions: ['work'] });
    const date = fragrance({ occasions: ['date'] });
    const c = ctx([], [], { occasion: 'work' });
    expect(scoreFragrance(work, c).score - scoreFragrance(date, c).score).toBe(5);
  });

  it('applies fatigue for earlier suggestions that were not worn, but not for today’s', () => {
    const f = fragrance();
    const yesterday = new Date(2026, 11, 14, 9).toISOString();
    const thisMorning = new Date(2026, 11, 15, 8).toISOString();
    const base = scoreFragrance(f, ctx()).score;
    expect(scoreFragrance(f, ctx([], [{ fragrance_id: f.id, at: yesterday, source: 'today', outcome: 'shown' }])).score).toBe(base - 1);
    expect(scoreFragrance(f, ctx([], [{ fragrance_id: f.id, at: thisMorning, source: 'today', outcome: 'shown' }])).score).toBe(base);
    // A skip today (spin again) does count immediately
    expect(scoreFragrance(f, ctx([], [{ fragrance_id: f.id, at: thisMorning, source: 'roulette', outcome: 'skipped' }])).score).toBe(
      base - 2.5,
    );
    // If it was worn after being suggested, no fatigue
    const worn = [wear(f.id, '2026-12-14')];
    expect(
      scoreFragrance(f, ctx(worn, [{ fragrance_id: f.id, at: yesterday, source: 'today', outcome: 'shown' }])).reasons.some(
        (r) => r.text === 'Suggested recently',
      ),
    ).toBe(false);
  });
});

describe("today's picks", () => {
  it('diversifies families and avoids what was worn today', () => {
    const woods = [1, 2, 3].map((i) => fragrance({ name: `Wood ${i}`, family: 'woody', seasons: ['winter'], rating: 5 }));
    const citrus = fragrance({ name: 'Citrus', family: 'citrus', rating: 4 });
    const amber = fragrance({ name: 'Amber', family: 'amber', rating: 4, seasons: ['winter'] });
    const picks = pickForToday([...woods, citrus, amber], ctx([wear(woods[0]!.id, TODAY)]));
    const names = picks.map((p) => p.fragrance.name);
    expect(names).toHaveLength(3);
    expect(names).not.toContain('Wood 1');
    expect(new Set(picks.map((p) => p.fragrance.family)).size).toBe(3);
  });

  it('rotates: yesterday’s unworn picks give way to others the next day', () => {
    const all = Array.from({ length: 6 }, (_, i) => fragrance({ name: `F${i}`, family: 'woody' }));
    const day1 = pickForToday(all, ctx()).map((p) => p.fragrance.id);
    const events: SuggestionEvent[] = day1.map((id) => ({
      fragrance_id: id,
      at: new Date(2026, 11, 14, 9).toISOString(),
      source: 'today',
      outcome: 'shown',
    }));
    const day2 = pickForToday(all, ctx([], events)).map((p) => p.fragrance.id);
    expect(day2.filter((id) => day1.includes(id))).toHaveLength(0);
  });

  it('"suggest others" excludes what was passed on, then cycles back', () => {
    const all = Array.from({ length: 5 }, (_, i) => fragrance({ name: `F${i}` }));
    const first = pickForToday(all, ctx()).map((p) => p.fragrance.id);
    const second = pickForToday(all, ctx(), 3, new Set(first)).map((p) => p.fragrance.id);
    expect(second).toHaveLength(2);
    expect(second.some((id) => first.includes(id))).toBe(false);
    expect(pickForToday(all, ctx(), 3, new Set(all.map((f) => f.id)))).toHaveLength(3);
  });

  it('still suggests something from a one-bottle collection worn today', () => {
    const only = fragrance();
    expect(pickForToday([only], ctx([wear(only.id, TODAY)]))).toHaveLength(1);
  });
});

describe('gathering dust and wishlist', () => {
  it('lists never-worn first, then the longest rested', () => {
    const a = fragrance({ name: 'A' });
    const b = fragrance({ name: 'B' });
    const c = fragrance({ name: 'C' });
    const out = gatheringDust([a, b, c], indexWears([wear(b.id, '2026-01-01'), wear(c.id, '2026-12-01')]), TODAY);
    expect(out.map((x) => x.fragrance.name)).toEqual(['A', 'B']);
  });

  it('ranks wishlist items by notes shared with loved, worn fragrances', () => {
    const loved = fragrance({ rating: 5, family: 'woody', notes_base: ['Vetiver', 'Cedar'] });
    const disliked = fragrance({ rating: 1, notes_top: ['Rose'] });
    const w1 = fragrance({ name: 'Vetiver one', wishlist: true, notes_base: ['vetiver'] });
    const w2 = fragrance({ name: 'Rose one', wishlist: true, notes_top: ['rose'] });
    const profile = tasteProfile([loved, disliked], indexWears([wear(loved.id, '2026-12-01')]), TODAY);
    const m = wishlistMatches([w1, w2], profile);
    expect(m.map((x) => x.fragrance.name)).toEqual(['Vetiver one']);
    expect(m[0]!.reason).toContain('vetiver');
  });
});

describe('roulette', () => {
  const formats = (fs: Fragrance[], f: HoldingFormat = 'bottle') => new Map(fs.map((x) => [x.id, new Set([f])]));

  it('respects filters: season, recent wears, formats', () => {
    const winter = fragrance({ name: 'Winter', seasons: ['winter'] });
    const summer = fragrance({ name: 'Summer', seasons: ['summer'] });
    const untagged = fragrance({ name: 'Any' });
    const worn = fragrance({ name: 'Worn' });
    const sample = fragrance({ name: 'Sample' });
    const fm = new Map([...formats([winter, summer, untagged, worn]), [sample.id, new Set<HoldingFormat>(['sample'])]]);
    const odds = rouletteOdds([winter, summer, untagged, worn, sample], fm, ctx([wear(worn.id, '2026-12-14')]), {
      ...DEFAULT_ROULETTE,
      formats: ['bottle'],
    });
    expect(odds.map((o) => o.scored.fragrance.name).sort()).toEqual(['Any', 'Winter']);
    expect(odds.reduce((s, o) => s + o.probability, 0)).toBeCloseTo(1, 10);
  });

  it('is weighted but gives everyone a chance, and is reproducible with a seed', () => {
    const fav = fragrance({ name: 'Fav', rating: 5, seasons: ['winter'] });
    const meh = fragrance({ name: 'Meh', rating: 2 });
    const odds = rouletteOdds([fav, meh], formats([fav, meh]), ctx(), DEFAULT_ROULETTE);
    expect(odds[0]!.scored.fragrance.name).toBe('Fav');
    expect(odds[1]!.probability).toBeGreaterThan(0.01);
    const rand = seededRandom(42);
    const counts = { Fav: 0, Meh: 0 } as Record<string, number>;
    for (let i = 0; i < 2000; i++) counts[spin(odds, rand)!.scored.fragrance.name]!++;
    expect(counts.Fav! / 2000).toBeCloseTo(odds[0]!.probability, 1);
    expect(counts.Meh).toBeGreaterThan(0);
    const again = seededRandom(7);
    const seq1 = [spin(odds, again), spin(odds, again)].map((o) => o!.scored.fragrance.id);
    const again2 = seededRandom(7);
    const seq2 = [spin(odds, again2), spin(odds, again2)].map((o) => o!.scored.fragrance.id);
    expect(seq1).toEqual(seq2);
  });

  it('a skip makes the same pick less likely on the next spin', () => {
    const a = fragrance({ name: 'A' });
    const b = fragrance({ name: 'B' });
    const before = rouletteOdds([a, b], formats([a, b]), ctx(), DEFAULT_ROULETTE);
    const after = rouletteOdds(
      [a, b],
      formats([a, b]),
      ctx([], [{ fragrance_id: a.id, at: new Date(2026, 11, 15, 12).toISOString(), source: 'roulette', outcome: 'skipped' }]),
      DEFAULT_ROULETTE,
    );
    const pa = (o: typeof before) => o.find((x) => x.scored.fragrance.id === a.id)!.probability;
    expect(pa(after)).toBeLessThan(pa(before));
  });

  it('returns nothing to spin when nothing is eligible', () => {
    expect(spin(rouletteOdds([], new Map(), ctx(), DEFAULT_ROULETTE), Math.random)).toBeNull();
  });
});
