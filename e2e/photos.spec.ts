import { expect, test, type Page, type Route } from '@playwright/test';
import { deflateSync } from 'node:zlib';
import { backup, importBackup, watchErrors } from './helpers';

// The online catalogues are mocked, so these tests are offline-safe and deterministic.
// Service workers are blocked so every request reaches the mocks.
test.use({ serviceWorkers: 'block' });

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = watchErrors(page);
});
test.afterEach(() => {
  expect(errors, 'browser console errors').toEqual([]);
});

/** A real PNG: a wine-coloured "bottle" on a white backdrop, like a shop photo. */
function bottlePng(w = 120, h = 160): Buffer {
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

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'x-api-key' };
const IMG = 'https://images.openbeautyfacts.org/images/products/000/000/000/1234/front_en.3';

interface Mocks {
  obfQueries: string[];
  fragella: { query: string; key: string | null }[];
}

async function mockCatalogues(page: Page): Promise<Mocks> {
  const m: Mocks = { obfQueries: [], fragella: [] };
  await page.route('https://world.openbeautyfacts.org/**', async (route: Route) => {
    const q = new URL(route.request().url()).searchParams.get('search_terms') ?? '';
    m.obfQueries.push(q);
    const products = /vibrato|sospiro/i.test(q)
      ? [
          {
            code: '1234567',
            product_name: 'Vibrato - Eau de Parfum 100ml',
            brands: 'Sospiro',
            image_front_url: `${IMG}.400.jpg`,
            image_front_small_url: `${IMG}.200.jpg`,
          },
        ]
      : [];
    await route.fulfill({
      status: 200,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify({ count: products.length, products }),
    });
  });
  await page.route('https://images.openbeautyfacts.org/**', (route) =>
    route.fulfill({ status: 200, headers: CORS, contentType: 'image/png', body: bottlePng() }),
  );
  await page.route('https://api.fragella.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-methods': 'GET' } });
    const url = new URL(route.request().url());
    m.fragella.push({ query: url.searchParams.get('search') ?? '', key: route.request().headers()['x-api-key'] ?? null });
    await route.fulfill({
      status: 200,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          _id: 'Erba-Pura',
          Name: 'Erba Pura',
          Brand: 'Xerjoff',
          Year: '2019',
          OilType: 'Eau de Parfum',
          'Main Accords': ['fruity', 'sweet'],
          'Image URL': 'https://images.openbeautyfacts.org/fragella/erba.png',
          Notes: { Top: [{ name: 'Orange' }], Middle: [{ name: 'Fruits' }], Base: [{ name: 'Amber' }, { name: 'Musk' }] },
        },
      ]),
    });
  });
  return m;
}

test('typing a name suggests the fragrance, fills the form and fetches a cut-out photo', async ({ page }) => {
  const m = await mockCatalogues(page);
  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('sospiro');
  const option = page.getByRole('option', { name: /Vibrato/ });
  await expect(option).toBeVisible();
  await option.click();

  await expect(page.getByLabel('Name')).toHaveValue('Vibrato');
  await expect(page.getByLabel('House')).toHaveValue('Sospiro');
  await expect(page.getByLabel('Concentration')).toHaveValue('edp');
  await expect(page.getByText('Photo found')).toBeVisible();
  await expect(page.getByText(/Background removed/)).toBeVisible();
  expect(m.obfQueries).toContain('sospiro');
  expect(m.fragella).toEqual([]); // no key, so Fragella is never asked

  await page.getByRole('button', { name: 'Add to shelf' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Vibrato' })).toBeVisible();
  const img = page.locator('.detail-head img.photo');
  await expect(img).toBeVisible();
  // the stored photo really is transparent around the bottle
  const alpha = await img.evaluate(async (el: HTMLImageElement) => {
    await el.decode();
    const c = document.createElement('canvas');
    c.width = el.naturalWidth;
    c.height = el.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(el, 0, 0);
    const corner = ctx.getImageData(0, 0, 1, 1).data[3];
    const middle = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[3];
    return { corner, middle };
  });
  expect(alpha).toEqual({ corner: 0, middle: 255 });
  await expect(page.getByRole('link', { name: 'Open Beauty Facts contributors, CC BY-SA 3.0' })).toHaveAttribute(
    'href',
    'https://world.openbeautyfacts.org/product/1234567',
  );

  // the photo survives a reload and shows on the shelf
  await page.reload();
  await expect(page.locator('.detail-head img.photo')).toBeVisible();
  await page.goto('./shelf');
  await expect(page.locator('main img.photo')).toHaveCount(1);
});

test('suggestions warn about duplicates already on the shelf', async ({ page }) => {
  await mockCatalogues(page);
  await importBackup(page, backup([{ name: 'Vibrato', house: 'Sospiro' }]));
  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('vibr');
  await expect(page.getByText('Already on your shelf')).toBeVisible();
  await expect(page.getByRole('link', { name: /Vibrato/ })).toBeVisible();
});

test('a Fragella key is used for suggestions and fills notes', async ({ page }) => {
  const m = await mockCatalogues(page);
  await page.goto('./settings');
  await page.getByLabel(/Fragella API key/).fill('test-key-12345');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Fragella key saved', { exact: true })).toBeVisible();
  await expect(page.getByText('test…2345')).toBeVisible(); // masked

  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('erba pura');
  await page.getByRole('option', { name: /Erba Pura/ }).click();
  await expect(page.getByLabel('House')).toHaveValue('Xerjoff');
  await expect(page.getByLabel('Release year')).toHaveValue('2019');
  await expect(page.getByLabel('Family')).toHaveValue('fruity');
  await expect(page.getByText('amber', { exact: true })).toBeVisible(); // base note chip
  expect(m.fragella[0]).toEqual({ query: 'erba pura', key: 'test-key-12345' });

  await page.goto('./settings');
  await page.getByRole('button', { name: 'Remove key' }).click();
  await expect(page.getByLabel(/Fragella API key/)).toBeVisible();
});

test('add, adjust and remove a photo from the detail page, including your own file', async ({ page }) => {
  await mockCatalogues(page);
  await importBackup(page, backup([{ name: 'Vibrato', house: 'Sospiro', owned: true }]));
  await page.goto('./shelf');
  await page.getByRole('link', { name: /Vibrato/ }).click();

  await page.getByRole('button', { name: 'Add a photo' }).click();
  const dialog = page.getByRole('dialog');
  // searched straight away
  await dialog.getByRole('button', { name: 'Use the photo of Sospiro Vibrato' }).click();
  await expect(dialog.getByRole('heading', { name: 'Adjust photo' })).toBeVisible();
  await expect(dialog.getByText('Tap any leftover background to remove it.')).toBeVisible();
  await dialog.getByLabel('How much to remove').fill('20');
  await dialog.getByRole('img', { name: /Preview/ }).click({ position: { x: 5, y: 5 } }); // a tap on leftover background
  await expect(dialog.getByRole('button', { name: 'Undo tap' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Save photo' }).click();
  await expect(page.getByText('Photo saved')).toBeVisible();
  await expect(page.locator('.detail-head img.photo')).toBeVisible();

  // replace it with a photo of your own, keeping its background
  await page.getByRole('button', { name: 'Change photo' }).click();
  await dialog.getByLabel('Photo file').setInputFiles({ name: 'mine.png', mimeType: 'image/png', buffer: bottlePng(60, 80) });
  await dialog.getByLabel('Remove background').uncheck();
  await dialog.getByRole('button', { name: 'Save photo' }).click();
  await expect(page.locator('.detail-head img.photo')).toBeVisible();
  await expect(page.locator('.photo-credit')).toHaveCount(0); // your own photo needs no credit

  // and remove it
  await page.getByRole('button', { name: 'Change photo' }).click();
  await dialog.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed')).toBeVisible();
  await expect(page.locator('.detail-head img.photo')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add a photo' })).toBeVisible();
});

test('a picture link from a site that blocks other apps explains what to do', async ({ page }) => {
  await mockCatalogues(page);
  // Playwright adds CORS headers to mocked replies, so simulate the browser refusing the load instead
  await page.route('https://shop.example/**', (route) => route.abort('accessdenied'));
  await importBackup(page, backup([{ name: 'Vibrato', house: 'Sospiro', owned: true }]));
  await page.goto('./shelf');
  await page.getByRole('link', { name: /Vibrato/ }).click();
  await page.getByRole('button', { name: 'Add a photo' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Or paste a picture’s address').fill('https://shop.example/vibrato.png');
  await dialog.getByRole('button', { name: 'Load' }).click();
  await expect(dialog.getByRole('alert')).toContainText('doesn’t let other apps load its pictures');
  errors = errors.filter((e) => !/CORS|blocked|Failed to load resource|ERR_FAILED/i.test(e)); // the browser logs the refusal itself
});

test('finds photos for the whole shelf, only for clear matches', async ({ page }) => {
  test.setTimeout(60_000);
  const m = await mockCatalogues(page);
  await importBackup(
    page,
    backup([
      { name: 'Vibrato', house: 'Sospiro', owned: true },
      { name: 'Unknown Thing', house: 'Nobody', owned: true },
    ]),
  );
  await page.goto('./settings');
  await expect(page.getByText('2 without a photo.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Find photos for my shelf' }).click();
  await expect(page.getByText('Found 1 of 2 photos')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('1 without a photo.', { exact: false })).toBeVisible();
  expect([...m.obfQueries].sort()).toEqual(['Nobody Unknown Thing', 'Sospiro Vibrato']); // shelf order is by id
});

test('photos are included in backups', async ({ page }) => {
  await mockCatalogues(page);
  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('sospiro');
  await page.getByRole('option', { name: /Vibrato/ }).click();
  await expect(page.getByText('Photo found')).toBeVisible();
  await page.getByRole('button', { name: 'Add to shelf' }).click();
  await expect(page.locator('.detail-head img.photo')).toBeVisible();

  await page.goto('./settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const file = await (await download).path();
  const json = JSON.parse(await (await import('node:fs/promises')).readFile(file, 'utf8'));
  expect(json.photos).toHaveLength(1);
  expect(json.photos[0].type).toMatch(/^image\/(webp|png)$/);
  expect(json.photos[0].credit).toBe('Open Beauty Facts contributors, CC BY-SA 3.0');
});
