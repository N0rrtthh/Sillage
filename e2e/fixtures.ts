import { test as base, expect, type Page } from '@playwright/test';
import { deflateSync } from 'node:zlib';

export { expect };

/** The perfume database every e2e build points at (VITE_PERFUME_DB_URL); answered by the fixture below. */
export const PERFUME_DB = 'https://perfumes.e2e.test';

/** A row of the `perfumes` table. */
export interface PerfumeRow {
  id: string;
  name: string;
  brand: string;
  release_year?: number | null;
  gender?: string | null;
  notes_top?: string[];
  notes_middle?: string[];
  notes_base?: string[];
  rating?: number | null;
  votes?: number | null;
  description?: string | null;
  longevity?: string | null;
  sillage?: string | null;
  image_url?: string | null;
  perfume_url?: string | null;
}

export const VIBRATO: PerfumeRow = {
  id: 'pdb-vibrato',
  name: 'Vibrato Sospiro for women and men',
  brand: 'Sospiro',
  release_year: 2010,
  gender: 'unisex',
  notes_top: ['Bergamot', 'Lemon'],
  notes_middle: ['Orange Blossom'],
  notes_base: ['Vanilla', 'Musk'],
  rating: 4.3,
  votes: 1200,
  description: 'Vibrato by Sospiro is a Amber Floral fragrance for women and men.',
  image_url: 'https://fimgs.net/mdimg/perfume/375x500.11111.jpg',
  perfume_url: 'https://www.fragrantica.com/perfume/Sospiro/Vibrato-11111.html',
};

export interface PerfumeDbMock {
  rows: PerfumeRow[];
  /** the words of each search, in order */
  searches: string[];
  /** pictures fetched through the photo-proxy relay */
  relayed: string[];
  /** pictures the app tried to read straight from Fragrantica (it can't, on the website) */
  direct: string[];
  /** what the relay sends for a picture */
  picture: Buffer;
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };

async function mockPerfumeDb(page: Page): Promise<PerfumeDbMock> {
  const db: PerfumeDbMock = { rows: [VIBRATO], searches: [], relayed: [], direct: [], picture: bottlePng() };
  await page.route(`${PERFUME_DB}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname === '/rest/v1/perfumes') {
      const words = [...(url.searchParams.get('and') ?? '').matchAll(/name\.ilike\.\*([^*]+)\*/g)].map((m) => m[1]!.toLowerCase());
      db.searches.push(words.join(' '));
      const rows = db.rows.filter((r) => words.every((w) => `${r.name} ${r.brand}`.toLowerCase().includes(w)));
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(rows) });
    }
    if (url.pathname === '/functions/v1/photo-proxy') {
      db.relayed.push(url.searchParams.get('url') ?? '');
      return route.fulfill({ status: 200, headers: CORS, contentType: 'image/png', body: db.picture });
    }
    return route.fulfill({ status: 404, headers: CORS, body: '' });
  });
  // Fragrantica's image host: thumbnails load as <img>, but a script reading one would be refused
  await page.route('https://fimgs.net/**', (route) => {
    if (route.request().resourceType() === 'fetch') {
      db.direct.push(route.request().url());
      return route.abort('accessdenied');
    }
    return route.fulfill({ status: 200, contentType: 'image/png', body: bottlePng(30, 40) });
  });
  return db;
}

/** Every test gets the mocked perfume database, so no test ever reaches a real server. */
export const test = base.extend<{ perfumeDb: PerfumeDbMock }>({
  perfumeDb: [
    async ({ page }, use) => {
      await use(await mockPerfumeDb(page));
    },
    { auto: true },
  ],
});

/** A real PNG: a wine-coloured "bottle" on a white backdrop, like a shop photo. */
export function bottlePng(w = 120, h = 160): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const inBottle = x >= 40 && x < 80 && y >= 30 && y < 140;
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = inBottle ? 107 : 255;
      raw[o + 1] = inBottle ? 29 : 255;
      raw[o + 2] = inBottle ? 53 : 255;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
