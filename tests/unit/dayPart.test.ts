import { describe, expect, it } from 'vitest';
import { dayPartOf, msToNextDayPart } from '../../src/domain/dates';
import { indexSuggestions, indexWears, nightLean, pickForToday, scoreFragrance, type ScoreContext } from '../../src/domain/recommend';
import { fragrance } from './fixtures';

const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m);
const HOUR = 3_600_000;

describe('day or night, from the device clock', () => {
  it('is day from 06:00 to 17:59 and night otherwise', () => {
    expect(dayPartOf(at(5, 59))).toBe('night');
    expect(dayPartOf(at(6, 0))).toBe('day');
    expect(dayPartOf(at(12))).toBe('day');
    expect(dayPartOf(at(17, 59))).toBe('day');
    expect(dayPartOf(at(18, 0))).toBe('night');
    expect(dayPartOf(at(23, 30))).toBe('night');
    expect(dayPartOf(at(0, 15))).toBe('night');
  });

  it('knows when it next changes, across midnight too', () => {
    expect(msToNextDayPart(at(17, 30))).toBe(HOUR / 2);
    expect(msToNextDayPart(at(3))).toBe(3 * HOUR);
    expect(msToNextDayPart(at(22))).toBe(8 * HOUR);
    expect(msToNextDayPart(at(6))).toBe(12 * HOUR);
  });
});

const ctx = (extra: Partial<ScoreContext> = {}): ScoreContext => ({
  today: '2026-12-16',
  startOfToday: at(0).getTime(),
  season: 'winter',
  occasion: null,
  wearsByFragrance: indexWears([]),
  suggestionsByFragrance: indexSuggestions([]),
  ...extra,
});

describe('suggestions follow the time of day', () => {
  const evening = fragrance({ name: 'Evening', family: 'amber', occasions: ['evening', 'date'] });
  const office = fragrance({ name: 'Office', family: 'citrus', occasions: ['work', 'daily'] });
  const plain = fragrance({ name: 'Plain', family: 'floral' });

  it('reads the lean from occasions and family', () => {
    expect(nightLean(evening)).toBe(1);
    expect(nightLean(office)).toBe(-1);
    expect(nightLean(plain)).toBe(0); // floral alone says nothing about the time
    expect(nightLean(fragrance({ family: 'amber', occasions: ['work'] }))).toBe(0); // balanced
  });

  it('at night favours evening scents and says why', () => {
    const night = ctx({ dayPart: 'night' });
    const e = scoreFragrance(evening, night);
    const o = scoreFragrance(office, night);
    expect(e.score).toBeGreaterThan(o.score);
    expect(e.reasons.map((r) => r.text)).toContain('Made for the evening');
    expect(o.reasons.map((r) => r.text)).toContain('More of a daytime scent');
    expect(pickForToday([office, plain, evening], night, 1)[0]!.fragrance.name).toBe('Evening');
  });

  it('by day favours daytime scents', () => {
    const day = ctx({ dayPart: 'day' });
    expect(scoreFragrance(office, day).reasons.map((r) => r.text)).toContain('Easy to wear by day');
    expect(scoreFragrance(evening, day).reasons.map((r) => r.text)).toContain('Better saved for the evening');
    expect(pickForToday([evening, plain, office], day, 1)[0]!.fragrance.name).toBe('Office');
  });

  it('weighs less than the season, and nothing when the time is left out', () => {
    const summerEvening = fragrance({ family: 'amber', occasions: ['evening'], seasons: ['summer'] });
    const winterOffice = fragrance({ family: 'citrus', occasions: ['work'], seasons: ['winter'] });
    expect(scoreFragrance(winterOffice, ctx({ dayPart: 'night' })).score).toBeGreaterThan(
      scoreFragrance(summerEvening, ctx({ dayPart: 'night' })).score,
    );
    expect(scoreFragrance(evening, ctx()).score).toBe(scoreFragrance(office, ctx()).score);
  });
});
