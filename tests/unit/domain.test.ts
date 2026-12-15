import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, isIsoDate, localDate, relativeDays, seasonOf } from '../../src/domain/dates';
import { applyFilter, buildShelfRows, DEFAULT_FILTER, matchesQuery } from '../../src/domain/search';
import { statusOf } from '../../src/domain/status';
import { canonicalEndpoints, relationId } from '../../src/domain/ids';
import { fragranceInput, holdingInput } from '../../src/domain/validation';
import { fragrance, holding, wear } from './fixtures';

describe('dates', () => {
  it('formats the local date, not UTC', () => {
    expect(localDate(new Date(2026, 11, 15, 23, 59))).toBe('2026-12-15');
  });
  it('counts days across month and leap boundaries', () => {
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('rejects impossible dates', () => {
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-2-3')).toBe(false);
    expect(isIsoDate('2024-02-29')).toBe(true);
  });
  it('derives seasons for each hemisphere', () => {
    expect(seasonOf('2026-12-15', 'north')).toBe('winter');
    expect(seasonOf('2026-12-15', 'south')).toBe('summer');
    expect(seasonOf('2026-04-01', 'north')).toBe('spring');
    expect(seasonOf('2026-04-01', 'south')).toBe('autumn');
    expect(seasonOf('2026-07-01', 'south')).toBe('winter');
  });
  it('describes relative days', () => {
    expect(relativeDays('2026-12-15', '2026-12-15')).toBe('today');
    expect(relativeDays('2026-12-14', '2026-12-15')).toBe('yesterday');
    expect(relativeDays('2026-12-05', '2026-12-15')).toBe('10 days ago');
  });
});

describe('status from ownership history', () => {
  it('is in collection while any holding is open', () => {
    const f = fragrance();
    expect(statusOf(f, [holding(f.id, { released_on: '2025-06-01', released_how: 'sold' }), holding(f.id)])).toBe('collection');
  });
  it('is previously owned when every holding is closed', () => {
    const f = fragrance({ wishlist: true });
    expect(statusOf(f, [holding(f.id, { released_on: '2025-06-01', released_how: 'finished' })])).toBe('previously_owned');
  });
  it('ignores deleted holdings and falls back to the wishlist flag', () => {
    const f = fragrance({ wishlist: true });
    expect(statusOf(f, [holding(f.id, { deleted_at: '2026-01-01T00:00:00Z' })])).toBe('wishlist');
    expect(statusOf(fragrance(), [])).toBe('untracked');
  });
});

describe('search and filters', () => {
  const terre = fragrance({ name: 'Terre d’Hermès', house: 'Hermès', family: 'woody', notes_base: ['Vetiver'], seasons: ['autumn'] });
  const neroli = fragrance({
    name: 'Néroli Portofino',
    house: 'Tom Ford',
    family: 'citrus',
    notes_top: ['Neroli'],
    seasons: ['summer'],
    rating: 5,
  });
  const oud = fragrance({ name: 'Oud Wood', house: 'Tom Ford', family: 'woody', concentration: 'edp', personal_notes: 'Office safe' });

  it('ignores accents and case, and needs every word to match', () => {
    expect(matchesQuery(terre, 'hermes vetiver')).toBe(true);
    expect(matchesQuery(neroli, 'NEROLI')).toBe(true);
    expect(matchesQuery(terre, 'hermes rose')).toBe(false);
    expect(matchesQuery(oud, 'office')).toBe(true);
  });

  it('filters by status, family and season and sorts', () => {
    const status = new Map([
      [terre.id, 'collection' as const],
      [neroli.id, 'collection' as const],
      [oud.id, 'wishlist' as const],
    ]);
    const wears = [wear(terre.id, '2026-12-01'), wear(terre.id, '2026-12-10'), wear(neroli.id, '2026-08-01')];
    const rows = buildShelfRows([terre, neroli, oud], status, wears);
    expect(applyFilter(rows, DEFAULT_FILTER).map((r) => r.fragrance.name)).toEqual(['Néroli Portofino', 'Terre d’Hermès']);
    expect(applyFilter(rows, { ...DEFAULT_FILTER, status: 'all', family: 'woody' }).map((r) => r.fragrance.name)).toEqual([
      'Oud Wood',
      'Terre d’Hermès',
    ]);
    expect(applyFilter(rows, { ...DEFAULT_FILTER, season: 'summer' }).map((r) => r.fragrance.name)).toEqual(['Néroli Portofino']);
    const mostWorn = applyFilter(rows, { ...DEFAULT_FILTER, sort: 'most_worn' });
    expect(mostWorn[0]!.fragrance.name).toBe('Terre d’Hermès');
    expect(mostWorn[0]!.wearCount).toBe(2);
    expect(mostWorn[0]!.lastWorn).toBe('2026-12-10');
    expect(applyFilter(rows, { ...DEFAULT_FILTER, sort: 'least_recent' })[0]!.fragrance.name).toBe('Néroli Portofino');
  });
});

describe('relation ids', () => {
  it('orders symmetric endpoints and keeps directed ones as given', () => {
    expect(canonicalEndpoints('b', 'a', 'similar')).toEqual(['a', 'b']);
    expect(canonicalEndpoints('b', 'a', 'flanker_of')).toEqual(['b', 'a']);
  });
  it('derives the same id from either direction of a symmetric relation', async () => {
    const x = '11111111-1111-4111-8111-111111111111';
    const y = '22222222-2222-4222-8222-222222222222';
    expect(await relationId(x, y, 'similar')).toBe(await relationId(y, x, 'similar'));
    expect(await relationId(x, y, 'dupe_of')).not.toBe(await relationId(y, x, 'dupe_of'));
    expect(await relationId(x, y, 'similar')).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('validation', () => {
  const base = {
    name: ' Aventus ',
    house: 'Creed',
    concentration: 'edp',
    family: 'fruity',
    notes_top: ['Pineapple', 'pineapple', 'Bergamot'],
    notes_heart: [],
    notes_base: [],
    seasons: ['summer', 'summer'],
    occasions: [],
    rating: 4,
    wishlist: false,
    personal_notes: '',
    release_year: 2010,
  };
  it('trims, de-duplicates notes and seasons', () => {
    const out = fragranceInput.parse(base);
    expect(out.name).toBe('Aventus');
    expect(out.notes_top).toEqual(['Pineapple', 'Bergamot']);
    expect(out.seasons).toEqual(['summer']);
  });
  it('requires a name and house', () => {
    const r = fragranceInput.safeParse({ ...base, name: '  ', house: '' });
    expect(r.success).toBe(false);
  });
  it('requires released date and reason together, not before acquisition', () => {
    const h = {
      format: 'bottle',
      size_ml: 50,
      acquired_on: '2025-05-01',
      acquired_how: 'bought',
      price: null,
      currency: 'eur',
      source: '',
      released_on: '2025-04-01',
      released_how: 'sold',
      notes: '',
    };
    expect(holdingInput.safeParse(h).success).toBe(false);
    expect(holdingInput.safeParse({ ...h, released_on: '2025-06-01', released_how: null }).success).toBe(false);
    const ok = holdingInput.parse({ ...h, released_on: '2025-06-01' });
    expect(ok.currency).toBe('EUR');
  });
});
