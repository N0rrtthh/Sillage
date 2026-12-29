import { afterEach, describe, expect, it, vi } from 'vitest';
import { suggest } from '../../src/photos/catalog';
import { cleanFragranticaName, parsePerfumeRows, perfumeSearchUrl, searchPerfumeDb } from '../../src/photos/perfumeDb';

// a row of the `perfumes` table
const ROW = {
  id: '6f0c7d3e-1111-4222-8333-944445555666',
  name: 'Vibrato Sospiro Perfumes for women and men',
  brand: 'Sospiro Perfumes',
  release_year: 2010,
  gender: 'unisex',
  notes_top: ['Bergamot', 'Lemon'],
  notes_middle: ['Orange Blossom', 'Rose'],
  notes_base: ['Vanilla', 'Musk', 'Musk'],
  rating: 4.31,
  votes: 1203,
  description: 'Vibrato by Sospiro Perfumes is a Amber Floral fragrance for women and men. Vibrato was launched in 2010.',
  longevity: 'long lasting',
  sillage: 'strong',
  image_url: 'https://fimgs.net/mdimg/perfume/375x500.11111.jpg',
  perfume_url: 'https://www.fragrantica.com/perfume/Sospiro-Perfumes/Vibrato-11111.html',
  created_at: '2026-12-16T00:00:00Z',
};
const CFG = { url: 'https://proj.supabase.co', key: 'sb_publishable_test' };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('perfume database', () => {
  it('maps rows: cleans Fragrantica titles, lowercases notes, reads the family from the description', () => {
    const [it] = parsePerfumeRows([ROW]);
    expect(it).toMatchObject({
      provider: 'pdb',
      name: 'Vibrato',
      house: 'Sospiro Perfumes',
      release_year: 2010,
      family: 'amber',
      notes_top: ['bergamot', 'lemon'],
      notes_heart: ['orange blossom', 'rose'],
      notes_base: ['vanilla', 'musk'],
      image: ROW.image_url,
      source: ROW.perfume_url,
    });
    expect(parsePerfumeRows([{ name: '' }, { brand: 'x' }])).toEqual([]);
    expect(() => parsePerfumeRows({ perfumes: [] })).toThrow(/unexpected/);
  });

  it('cleans names', () => {
    expect(cleanFragranticaName('Sauvage Dior for men', 'Dior')).toBe('Sauvage');
    expect(cleanFragranticaName('Aventus Creed for men', 'Creed')).toBe('Aventus');
    expect(cleanFragranticaName('Le Male Elixir', 'Jean Paul Gaultier')).toBe('Le Male Elixir');
    expect(cleanFragranticaName('Dior Homme', 'Dior')).toBe('Homme'); // the house prefix goes too
  });

  it('builds a safe search: every word must match the name or the brand', () => {
    const url = new URL(perfumeSearchUrl(CFG.url, 'sospiro, vibrato (2010)*')!);
    expect(url.pathname).toBe('/rest/v1/perfumes');
    expect(url.searchParams.get('and')).toBe(
      '(or(name.ilike.*sospiro*,brand.ilike.*sospiro*),or(name.ilike.*vibrato*,brand.ilike.*vibrato*),or(name.ilike.*2010*,brand.ilike.*2010*))',
    );
    expect(perfumeSearchUrl(CFG.url, ' , ( ')).toBeNull();
  });

  it('searches with the publishable key in apikey only', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json([ROW]));
    const items = await searchPerfumeDb('vibrato', CFG);
    expect(items[0]!.name).toBe('Vibrato');
    const init = f.mock.calls[0]![1]!;
    expect(init.headers).toEqual({ apikey: 'sb_publishable_test', Accept: 'application/json' });
  });

  it('explains a missing table or a refused read', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ code: 'PGRST205' }, 404))
      .mockResolvedValueOnce(json({}, 401));
    await expect(searchPerfumeDb('vibrato', CFG)).rejects.toThrow(/no “perfumes” table/);
    await expect(searchPerfumeDb('vibrato', CFG)).rejects.toThrow(/read policy/);
  });

  it('feeds suggestions', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json([ROW]));
    const r = await suggest('sospiro vibrato', { perfumeDb: { search: (q, signal) => searchPerfumeDb(q, CFG, signal) } });
    expect(r.items.map((i) => [i.provider, i.name, i.house])).toEqual([['pdb', 'Vibrato', 'Sospiro Perfumes']]);
  });
});
