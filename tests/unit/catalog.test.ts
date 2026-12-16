import { describe, expect, it } from 'vitest';
import {
  bestPhotoMatch,
  cleanProductName,
  concentrationFrom,
  familyFromAccords,
  matchScore,
  suggest,
  type CatalogItem,
} from '../../src/photos/catalog';

describe('catalogue: names', () => {
  it('reads concentrations and families from free text', () => {
    expect(concentrationFrom('Extrait de Parfum')).toBe('extrait');
    expect(concentrationFrom('Eau de Toilette 125 ml')).toBe('edt');
    expect(concentrationFrom('EDP')).toBe('edp');
    expect(concentrationFrom('Eau de Cologne')).toBe('edc');
    expect(concentrationFrom('Le Parfum')).toBe('parfum');
    expect(concentrationFrom('Sauvage')).toBeNull();
    expect(familyFromAccords(['sweet', 'vanilla'])).toBe('gourmand');
    expect(familyFromAccords(['warm spicy'])).toBe('spicy');
    expect(familyFromAccords(['unknown'])).toBeNull();
  });

  it('cleans product titles', () => {
    expect(cleanProductName('J.P. Gaultier Le Male - Eau de Toilette    125 ml', 'J.P. Gaultier')).toBe('Le Male');
    expect(cleanProductName('Le Male Le Parfum', 'Jean Paul Gaultier')).toBe('Le Male Le Parfum');
    expect(cleanProductName('Sauvage EDT', 'Dior')).toBe('Sauvage');
    expect(cleanProductName('Eau de Parfum', 'X')).toBe('Eau de Parfum'); // never strip to nothing
    expect(cleanProductName('j.p.gaultier &quot;le mâle&quot;', '')).toBe('J.p.gaultier "le Mâle"');
    expect(cleanProductName('bleu de chanel', 'Chanel')).toBe('Bleu de Chanel');
    expect(cleanProductName("terre d'hermès", 'Hermès')).toBe("Terre d'Hermès");
    expect(cleanProductName('Aventus', 'Creed')).toBe('Aventus'); // mixed case is left alone
    expect(cleanProductName('Sauvage', 'Dior')).toBe('Sauvage');
  });
});

const item = (name: string, house: string, image: string | null = 'https://x/y.jpg'): CatalogItem => ({
  key: name,
  provider: 'pdb',
  name,
  house,
  concentration: null,
  family: null,
  release_year: null,
  notes_top: [],
  notes_heart: [],
  notes_base: [],
  seasons: [],
  occasions: [],
  image,
  thumb: image,
  credit: 'c',
  source: null,
});

describe('catalogue: matching', () => {
  it('suggests "Sospiro Vibrato" for "sospiro", and needs every typed word', () => {
    expect(matchScore(item('Vibrato', 'Sospiro'), 'sospiro')).toBeGreaterThan(0);
    expect(matchScore(item('Sospiro Vibrato', 'Sospiro Perfumes'), 'sospiro vib')).toBeGreaterThan(0);
    expect(matchScore(item('Vibrato', 'Sospiro'), 'sospiro erba')).toBe(0);
    expect(matchScore(item('Terre d’Hermès', 'Hermès'), 'terre hermes')).toBeGreaterThan(0); // accents ignored
  });

  it('picks a photo only when the result clearly is the fragrance', () => {
    const results = [item('Coconut oil', "Shalimar's"), item('Shalimar', 'Guerlain', null), item('Shalimar Eau de Parfum', 'Guerlain')];
    expect(bestPhotoMatch(results, 'Shalimar', 'Guerlain')?.name).toBe('Shalimar Eau de Parfum');
    expect(bestPhotoMatch(results, 'Mitsouko', 'Guerlain')).toBeNull();
    expect(bestPhotoMatch([item('Sauvage', 'Dior')], 'Sauvage', 'Chanel')).toBeNull(); // wrong house
  });
});

describe('catalogue: suggest()', () => {
  const source = (items: CatalogItem[], seen: string[] = []) => ({
    search: async (q: string) => {
      seen.push(q);
      return items;
    },
  });

  it('ranks your database’s results by how well they match, and drops duplicates', async () => {
    const r = await suggest('sospiro vibrato', {
      perfumeDb: source([
        item('Erba Pura', 'Sospiro Perfumes'), // doesn't contain "vibrato": dropped
        item('Vibrato Extrait', 'Sospiro Perfumes'),
        item('Vibrato', 'Sospiro Perfumes'),
        item('Vibrato', 'Sospiro Perfumes'), // scraped twice
      ]),
    });
    expect(r.items.map((i) => i.name)).toEqual(['Vibrato Extrait', 'Vibrato']);
  });

  it('ties keep the database’s order (most voted first)', async () => {
    const r = await suggest('aventus', { perfumeDb: source([item('Aventus', 'Creed'), item('Aventus', 'Creed Boutique')]) });
    expect(r.items.map((i) => i.house)).toEqual(['Creed', 'Creed Boutique']);
  });

  it('searches nothing without a database or for very short queries', async () => {
    const seen: string[] = [];
    expect(await suggest('vibrato', { perfumeDb: null })).toEqual({ items: [] });
    expect(await suggest('ab', { perfumeDb: source([item('Abc', 'X')], seen) })).toEqual({ items: [] });
    expect(seen).toEqual([]);
  });

  it('passes errors and cancellation through', async () => {
    const failing = (e: unknown) => ({ search: () => Promise.reject(e) });
    await expect(suggest('vibrato', { perfumeDb: failing(new Error('Your perfume database has no “perfumes” table.')) })).rejects.toThrow(
      /perfumes/,
    );
    await expect(suggest('vibrato', { perfumeDb: failing(new DOMException('Aborted', 'AbortError')) })).rejects.toThrow('Aborted');
  });
});
