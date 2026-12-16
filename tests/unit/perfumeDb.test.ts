import { afterEach, describe, expect, it, vi } from 'vitest';
import { suggest } from '../../src/photos/catalog';
import {
  cleanFragranticaName,
  isFragranticaPage,
  parsePerfumeRows,
  perfumeSearchUrl,
  scrapeBrand,
  scrapeByUrl,
  searchPerfumeDb,
  type FetchStage,
} from '../../src/photos/perfumeDb';

// shaped like PerfumAPI's PerfumeResponse (from its OpenAPI schema)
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
const API = 'https://api.test';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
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
      details: { rating: 4.31, votes: 1203, gender: 'unisex', longevity: 'long lasting', sillage: 'strong' },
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

describe('fetching new perfumes through PerfumAPI', () => {
  it('only accepts Fragrantica perfume pages', async () => {
    expect(isFragranticaPage(ROW.perfume_url)).toBe(true);
    expect(isFragranticaPage('https://www.fragrantica.com/designers/Dior.html')).toBe(false);
    expect(isFragranticaPage('http://www.fragrantica.com/perfume/a/b.html')).toBe(false);
    await expect(scrapeByUrl('https://example.com/x.html', 't', () => undefined, undefined, API)).rejects.toThrow(/isn’t a Fragrantica/);
  });

  it('sends the token and the page, reports its stages, and returns what was saved', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      calls.push({ url: String(input), init: init! });
      if (String(input).endsWith('/health')) return json({ status: 'healthy' });
      return json({ status: 'success', message: 'ok', scraped_count: 1, inserted_count: 1, perfumes: [ROW] });
    });
    const stages: FetchStage[] = [];
    const items = await scrapeByUrl(ROW.perfume_url, 'jwt-token', (s) => stages.push(s), undefined, API);
    expect(items.map((i) => i.name)).toEqual(['Vibrato']);
    expect(stages).toEqual(['scraping']); // awake already: no "waking"
    const post = calls[1]!;
    expect(post.url).toBe(`${API}/scrape/url`);
    expect(post.init.method).toBe('POST');
    expect(post.init.headers).toMatchObject({ Authorization: 'Bearer jwt-token', 'Content-Type': 'application/json' });
    expect(JSON.parse(String(post.init.body))).toEqual({ perfume_url: ROW.perfume_url });
  });

  it('says it is waking a sleeping server', async () => {
    vi.useFakeTimers();
    let wake!: () => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/health')) {
        await new Promise<void>((r) => (wake = r));
        return json({ status: 'healthy' });
      }
      return json({ status: 'success', message: '', scraped_count: 3, inserted_count: 3, perfumes: [ROW, ROW, ROW] });
    });
    const stages: FetchStage[] = [];
    const p = scrapeBrand('Sospiro Perfumes', 50, 't', (s) => stages.push(s), undefined, API);
    await vi.advanceTimersByTimeAsync(3000);
    expect(stages).toEqual(['waking']);
    wake();
    await vi.advanceTimersByTimeAsync(0);
    const items = await p;
    expect(stages).toEqual(['waking', 'scraping']);
    expect(items).toHaveLength(3);
  });

  it('caps the brand count and needs a house', async () => {
    const f = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) =>
        String(input).endsWith('/health') ? json({}) : json({ status: 'success', message: '', scraped_count: 0, inserted_count: 0 }),
      );
    expect(await scrapeBrand('Xerjoff', 500, 't', () => undefined, undefined, API)).toEqual([]);
    expect(JSON.parse(String(f.mock.calls[1]![1]!.body))).toEqual({ brand_name: 'Xerjoff', limit: 20 });
    await expect(scrapeBrand('  ', 5, 't', () => undefined, undefined, API)).rejects.toThrow(/house/);
  });

  it('turns server answers into plain messages', async () => {
    const reply = (status: number, body: unknown) =>
      vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async (input) => (String(input).endsWith('/health') ? json({}) : json(body, status)));
    reply(401, { detail: 'Invalid token' });
    await expect(scrapeByUrl(ROW.perfume_url, 't', () => undefined, undefined, API)).rejects.toThrow(/sign-in/);
    vi.restoreAllMocks();
    reply(422, { detail: [{ loc: ['body', 'perfume_url'], msg: 'field required', type: 'missing' }] });
    await expect(scrapeByUrl(ROW.perfume_url, 't', () => undefined, undefined, API)).rejects.toThrow('field required');
    vi.restoreAllMocks();
    reply(500, { detail: 'Fragrantica blocked the request' });
    await expect(scrapeByUrl(ROW.perfume_url, 't', () => undefined, undefined, API)).rejects.toThrow(/\(500\): Fragrantica blocked/);
    // PerfumAPI's real replies when its scrape fails: 200, a status word and no perfumes
    vi.restoreAllMocks();
    const failed = `Failed to scrape perfume from URL: ${ROW.perfume_url}`;
    reply(200, { status: 'error', message: failed, scraped_count: 0, inserted_count: 0, perfumes: [] });
    await expect(scrapeByUrl(ROW.perfume_url, 't', () => undefined, undefined, API)).rejects.toThrow(`couldn’t scrape it: ${failed}`);
    vi.restoreAllMocks();
    reply(200, {
      status: 'warning',
      message: "No perfumes were scraped for brand 'Dior'",
      scraped_count: 0,
      inserted_count: 0,
      perfumes: [],
    });
    await expect(scrapeBrand('Dior', 3, 't', () => undefined, undefined, API)).rejects.toThrow("No perfumes were scraped for brand 'Dior'");
    // a warning that still brought perfumes back is a result, not an error
    vi.restoreAllMocks();
    reply(200, { status: 'warning', message: 'Some were skipped', scraped_count: 1, inserted_count: 1, perfumes: [ROW] });
    expect(await scrapeBrand('Dior', 3, 't', () => undefined, undefined, API)).toHaveLength(1);
  });

  it('explains when the browser can’t reach the server', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(scrapeByUrl(ROW.perfume_url, 't', () => undefined, undefined, API)).rejects.toThrow(/CORS/);
  });
});
