import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bestPhotoMatch,
  cleanProductName,
  concentrationFrom,
  familyFromAccords,
  matchScore,
  parseFragella,
  parseOpenBeautyFacts,
  looksLikePerfume,
  suggest,
  type CatalogItem,
} from '../../src/photos/catalog';

// shaped like real Open Beauty Facts search results
const OBF_REPLY = {
  count: 3,
  products: [
    {
      code: '3346131430741',
      product_name: "Hermes Terre D'Hermes Eau Intense Vetiver - Eau de Parfum    100ml",
      brands: 'Hermès',
      image_front_url: 'https://images.openbeautyfacts.org/images/products/334/613/143/0741/front_fr.3.400.jpg',
      image_front_small_url: 'https://images.openbeautyfacts.org/images/products/334/613/143/0741/front_fr.3.200.jpg',
    },
    {
      code: '3346470122000',
      product_name: 'Shalimar',
      brands: 'Guerlain,Guerlain Paris',
      image_front_url: 'https://images.openbeautyfacts.org/x/front_fr.7.400.jpg',
    },
    { code: '1', product_name: '', brands: 'Nameless' },
    { code: '2', product_name: 'No image', brands: 'X', image_front_url: 'http://insecure.example/a.jpg' },
  ],
};

// Fragella's documented sample reply
const FRAGELLA_REPLY = [
  {
    _id: 'EauSauvage',
    Name: 'Eau Sauvage',
    Brand: 'Christian Dior',
    Year: '1966',
    'Image URL': 'https://cdn.example/eau-sauvage.webp',
    OilType: 'Eau de Parfum',
    'Main Accords': ['aromatic', 'citrus', 'fresh spicy', 'woody'],
    'Season Ranking': [
      { name: 'spring', score: 2.353 },
      { name: 'summer', score: 1.212 },
      { name: 'fall', score: 1.051 },
      { name: 'winter', score: 0.469 },
    ],
    'Occasion Ranking': [
      { name: 'professional', score: 2.636 },
      { name: 'casual', score: 1.145 },
      { name: 'night out', score: 0 },
    ],
    Notes: {
      Top: [{ name: 'Lemon' }, { name: 'Bergamot' }, { name: 'Basil' }],
      Middle: [{ name: 'Jasmine' }, { name: 'Coriander' }],
      Base: [{ name: 'Forest Moss' }, { name: 'Vetiver' }, { name: 'Musk' }],
    },
  },
  { _id: 'Broken', Brand: 'No name' },
];

describe('catalogue: parsing', () => {
  it('maps Open Beauty Facts products, cleaning names and using the full-size photo', () => {
    const items = parseOpenBeautyFacts(OBF_REPLY);
    expect(items).toHaveLength(3); // the nameless one is dropped
    const t = items[0]!;
    expect(t.house).toBe('Hermès');
    expect(t.name).toBe("Terre D'Hermes Eau Intense Vetiver");
    expect(t.concentration).toBe('edp');
    expect(t.image).toBe('https://images.openbeautyfacts.org/images/products/334/613/143/0741/front_fr.3.full.jpg');
    expect(t.thumb).toMatch(/\.200\.jpg$/);
    expect(t.credit).toBe('Open Beauty Facts contributors, CC BY-SA 3.0');
    expect(t.source).toBe('https://world.openbeautyfacts.org/product/3346131430741');
    expect(items[1]!.house).toBe('Guerlain'); // first of several brands
    expect(items[2]!.image).toBeNull(); // never load images over http
  });

  it('maps Fragella fragrances to notes, family, seasons and occasions', () => {
    const [f, ...rest] = parseFragella(FRAGELLA_REPLY);
    expect(rest).toHaveLength(0);
    expect(f).toMatchObject({
      name: 'Eau Sauvage',
      house: 'Christian Dior',
      concentration: 'edp',
      family: 'aromatic',
      release_year: 1966,
      notes_top: ['lemon', 'bergamot', 'basil'],
      notes_heart: ['jasmine', 'coriander'],
      notes_base: ['forest moss', 'vetiver', 'musk'],
      seasons: ['spring'], // only those within 60% of the top score
      occasions: ['work'],
      image: 'https://cdn.example/eau-sauvage.webp',
    });
  });

  it('rejects replies of the wrong shape', () => {
    expect(() => parseOpenBeautyFacts({ error: 'x' })).toThrow(/unexpected/);
    expect(() => parseFragella({ products: [] })).toThrow(/unexpected/);
  });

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
  provider: 'obf',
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
  afterEach(() => vi.unstubAllGlobals());

  it('asks Fragella (with the key) and Open Beauty Facts, merging and de-duplicating', async () => {
    const calls: { url: string; key: string | null }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, key: new Headers(init.headers).get('x-api-key') });
      const body = url.includes('fragella')
        ? [{ _id: 'v', Name: 'Vibrato', Brand: 'Sospiro', 'Image URL': 'https://cdn.example/v.webp' }]
        : {
            products: [
              { code: '123456', product_name: 'Vibrato', brands: 'Sospiro' },
              { code: '9999', product_name: 'Unrelated', brands: 'Z' },
            ],
          };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const r = await suggest('sospiro', { fragellaKey: 'k-123' });
    expect(r.items.map((i) => [i.provider, i.name])).toEqual([['fragella', 'Vibrato']]);
    expect(calls.find((c) => c.url.includes('fragella'))?.key).toBe('k-123');
    expect(calls.find((c) => c.url.includes('openbeautyfacts'))?.key).toBeNull(); // the key goes nowhere else
  });

  it('without a key only Open Beauty Facts is asked; one source failing is a warning', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      if (url.includes('fragella')) return new Response('', { status: 401 });
      return new Response(JSON.stringify({ products: [{ code: '1234', product_name: 'Sauvage', brands: 'Dior' }] }), { status: 200 });
    });
    expect((await suggest('sauvage')).items).toHaveLength(1);
    expect(urls.every((u) => u.includes('openbeautyfacts'))).toBe(true);
    const r = await suggest('sauvage', { fragellaKey: 'bad' });
    expect(r.items).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/API key/);
  });

  it('reports being offline when nothing answers, and ignores very short queries', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(suggest('sauvage')).rejects.toThrow(/connection/);
    expect((await suggest('sa')).items).toEqual([]);
  });

  it('drops cosmetics that are not perfume', () => {
    const items = parseOpenBeautyFacts({
      products: [
        { code: '1', product_name: 'coconut oil', brands: "Shalimar's", categories_tags: ['en:coconut oil'] },
        { code: '2', product_name: 'Shalimar', brands: 'Guerlain', categories_tags: ['en:perfumes', 'en:eau-de-toilette'] },
        { code: '3', product_name: 'Sauvage', brands: 'Dior', categories_tags: ['en:hygiene', 'en:deodorants'] },
        { code: '4', product_name: 'bleu de chanel', brands: 'Chanel' }, // uncategorised: kept
        {
          code: '5',
          product_name: 'Cosmia sauvage - eau de parfum',
          brands: 'Cosmia',
          categories_tags: ['en:non-food-products', 'en:open-beauty-facts'],
        },
        { code: '6', product_name: 'Le Male Elixir', brands: 'JPG', categories_tags: ['nl:Beauty', 'nl:Herenparfum'] },
        { code: '7', product_name: 'Gel douche mûre sauvage', brands: 'Cosmia', categories_tags: ['en:shower-gels'] },
      ],
    });
    expect(items.map((i) => i.key)).toEqual(['obf:2', 'obf:4', 'obf:5', 'obf:6']);
    expect(looksLikePerfume('Lait corps', ['en:non-food-products'])).toBe(true); // nothing to go on: kept
  });
});
