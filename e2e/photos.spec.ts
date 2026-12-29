import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { backup, importBackup, watchErrors } from './helpers';
import { bottlePng, expect, test, VIBRATO } from './fixtures';

// The perfume database and the photo relay are mocked (fixtures.ts), so these tests are
// offline-safe and deterministic. Service workers are blocked so every request reaches the mocks.
test.use({ serviceWorkers: 'block' });

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = watchErrors(page);
});
test.afterEach(() => {
  expect(errors, 'browser console errors').toEqual([]);
});

const CREDIT = 'Fragrantica, via your perfume database';

/** Reads a shown photo back: its format chunk and the alpha at a corner and in the middle. */
async function inspect(img: Locator) {
  return img.evaluate(async (el: HTMLImageElement) => {
    const buf = new Uint8Array(await (await fetch(el.src)).arrayBuffer());
    const fourcc = (o: number) => String.fromCharCode(...buf.slice(o, o + 4));
    await el.decode();
    const c = document.createElement('canvas');
    c.width = el.naturalWidth;
    c.height = el.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(el, 0, 0);
    return {
      format: `${fourcc(8)} ${fourcc(12)}`, // "WEBP VP8L" is lossless WebP
      corner: ctx.getImageData(0, 0, 1, 1).data[3],
      middle: ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[3],
    };
  });
}

const openDetail = async (page: Page, name: RegExp) => {
  await page.goto('./shelf');
  await page.getByRole('link', { name }).click();
};

test('typing a name suggests it from your perfume database, fills the form and fetches a cut-out photo', async ({ page, perfumeDb }) => {
  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('sospiro');
  const option = page.getByRole('option', { name: /Vibrato/ });
  await expect(option).toBeVisible();
  await expect(option).toContainText('bergamot · lemon · orange blossom');
  await option.click();

  await expect(page.getByLabel('Name')).toHaveValue('Vibrato'); // Fragrantica's "… for women and men" is gone
  await expect(page.getByLabel('House')).toHaveValue('Sospiro');
  await expect(page.getByLabel('Family')).toHaveValue('amber');
  await expect(page.getByLabel('Release year')).toHaveValue('2010');
  await expect(page.getByText('Photo found')).toBeVisible();
  await expect(page.getByText(/Background removed/)).toBeVisible();
  expect(perfumeDb.searches).toContain('sospiro');
  // the website can't read Fragrantica's pictures itself, so the photo came through the relay
  expect(perfumeDb.relayed).toEqual([VIBRATO.image_url]);
  expect(perfumeDb.direct).toEqual([]);

  await page.getByRole('button', { name: 'Add to shelf' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Vibrato' })).toBeVisible();
  const img = page.locator('.detail-head img.photo');
  await expect(img).toBeVisible();
  // stored losslessly, and really transparent around the bottle
  expect(await inspect(img)).toEqual({ format: 'WEBP VP8L', corner: 0, middle: 255 });
  await expect(page.getByRole('link', { name: CREDIT })).toHaveAttribute('href', VIBRATO.perfume_url!);

  // the photo survives a reload and shows on the shelf
  await page.reload();
  await expect(page.locator('.detail-head img.photo')).toBeVisible();
  await page.goto('./shelf');
  await expect(page.locator('main img.photo')).toHaveCount(1);
});

test('suggestions warn about duplicates already on the shelf', async ({ page }) => {
  await importBackup(page, backup([{ name: 'Vibrato', house: 'Sospiro' }]));
  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('vibr');
  await expect(page.getByText('Already on your shelf')).toBeVisible();
  await expect(page.getByRole('link', { name: /Vibrato/ })).toBeVisible();
});

test('a perfume missing from the database is added by hand', async ({ page }) => {
  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('Nobody Knows This');
  await expect(page.getByText('Not in your perfume database. Fill it in by hand.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Fragrantica/ })).toHaveCount(0);
  await page.getByLabel('House').fill('Somewhere');
  await page.getByRole('button', { name: 'Add to shelf' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Nobody Knows This' })).toBeVisible();
});

test('add, adjust and remove a photo from the detail page, including your own file', async ({ page }) => {
  await importBackup(page, backup([{ name: 'Vibrato', house: 'Sospiro', owned: true }]));
  await openDetail(page, /Vibrato/);

  await page.getByRole('button', { name: 'Add a photo' }).click();
  const dialog = page.getByRole('dialog');
  // searched straight away
  await dialog.getByRole('button', { name: 'Use the photo of Sospiro Vibrato' }).click();
  await expect(dialog.getByRole('heading', { name: 'Adjust photo' })).toBeVisible();
  // a plain shop backdrop: the exact backdrop method is chosen by itself
  await expect(dialog.getByRole('button', { name: 'Plain backdrop' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByLabel('How much to remove').fill('20');
  await dialog.getByRole('img', { name: /Preview/ }).click({ position: { x: 5, y: 5 } }); // a tap on leftover background
  await expect(dialog.getByRole('button', { name: 'Undo' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Save photo' }).click();
  await expect(page.getByText('Photo saved')).toBeVisible();
  await expect(page.locator('.detail-head img.photo')).toBeVisible();

  // replace it with a photo of your own, keeping its background
  const before = (await page.locator('.detail-head img.photo').getAttribute('src'))!;
  await page.getByRole('button', { name: 'Change photo' }).click();
  await dialog.getByLabel('Photo file').setInputFiles({ name: 'mine.png', mimeType: 'image/png', buffer: bottlePng(60, 80) });
  await dialog.getByRole('button', { name: 'Keep background' }).click();
  await dialog.getByRole('button', { name: 'Save photo' }).click();
  const img = page.locator('.detail-head img.photo');
  await expect(img).not.toHaveAttribute('src', before); // the new photo is showing (the old one's address is gone)
  expect(await inspect(img)).toEqual({ format: 'WEBP VP8L', corner: 255, middle: 255 }); // nothing removed
  await expect(page.locator('.photo-credit')).toHaveCount(0); // your own photo needs no credit

  // and remove it
  await page.getByRole('button', { name: 'Change photo' }).click();
  await dialog.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed')).toBeVisible();
  await expect(page.locator('.detail-head img.photo')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add a photo' })).toBeVisible();
});

test('the smart remover cuts a bottle out of a real photo with a busy background', async ({ page }) => {
  test.setTimeout(90_000);
  await importBackup(page, backup([{ name: 'Blue Glass', house: 'Somewhere', owned: true }]));
  await openDetail(page, /Blue Glass/);
  await page.getByRole('button', { name: 'Add a photo' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Photo file').setInputFiles({
    name: 'bottle.jpg',
    mimeType: 'image/jpeg',
    buffer: await readFile(new URL('./fixtures/perfume-glass-bottle.jpg', import.meta.url)),
  });
  // a wooden shelf and a wall behind: no plain backdrop, so the smart remover is chosen
  await expect(dialog.getByRole('button', { name: 'Smart' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.photo-stage')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });

  // the brush brings an area back, and one undo takes the whole stroke away
  await dialog.getByRole('button', { name: /Brings back/ }).click();
  const box = (await dialog.getByRole('img', { name: /Preview/ }).boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 10, { steps: 8 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Undo' }).click();
  await expect(dialog.getByRole('button', { name: 'Undo' })).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Save photo' }).click();
  // saving re-runs the cut-out and a lossless encode of a 1200 px photo: seconds, more on a loaded machine
  await expect(page.getByText('Photo saved')).toBeVisible({ timeout: 20_000 });
  // the shelf and the wall are gone, the bottle stays
  expect(await inspect(page.locator('.detail-head img.photo'))).toEqual({ format: 'WEBP VP8L', corner: 0, middle: 255 });
});

test('a picture link from a site that blocks other apps explains what to do', async ({ page }) => {
  // Playwright adds CORS headers to mocked replies, so simulate the browser refusing the load instead
  await page.route('https://shop.example/**', (route) => route.abort('accessdenied'));
  await importBackup(page, backup([{ name: 'Vibrato', house: 'Sospiro', owned: true }]));
  await openDetail(page, /Vibrato/);
  await page.getByRole('button', { name: 'Add a photo' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Or paste a picture’s address').fill('https://shop.example/vibrato.png');
  await dialog.getByRole('button', { name: 'Load' }).click();
  await expect(dialog.getByRole('alert')).toContainText('doesn’t let other apps load its pictures');
  errors = errors.filter((e) => !/CORS|blocked|Failed to load resource|ERR_FAILED/i.test(e)); // the browser logs the refusal itself
});

test('says when the photo relay isn’t deployed on your project yet', async ({ page }) => {
  await page.route('https://perfumes.e2e.test/functions/v1/photo-proxy**', (route) =>
    route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{"code":"NOT_FOUND"}' }),
  );
  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('sospiro');
  await page.getByRole('option', { name: /Vibrato/ }).click();
  await expect(page.locator('.photo-slot')).toContainText('isn’t deployed on your Supabase project yet');
  errors = errors.filter((e) => !/Failed to load resource/i.test(e)); // the browser logs the 404 itself
});

test('finds photos for the whole shelf, only for clear matches', async ({ page, perfumeDb }) => {
  test.setTimeout(60_000);
  await importBackup(
    page,
    backup([
      { name: 'Vibrato', house: 'Sospiro', owned: true },
      { name: 'Unknown Thing', house: 'Nobody', owned: true },
    ]),
  );
  await page.goto('./settings');
  await expect(page.getByRole('heading', { name: 'Perfume database' })).toBeVisible();
  await expect(page.getByText('2 without a photo.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Find photos for my shelf' }).click();
  await expect(page.getByText('Found 1 of 2 photos')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('1 without a photo.', { exact: false })).toBeVisible();
  expect([...perfumeDb.searches].sort()).toEqual(['nobody unknown thing', 'sospiro vibrato']); // shelf order is by id
});

test('photos are included in backups', async ({ page }) => {
  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('sospiro');
  await page.getByRole('option', { name: /Vibrato/ }).click();
  await expect(page.getByText('Photo found')).toBeVisible();
  await page.getByRole('button', { name: 'Add to shelf' }).click();
  await expect(page.locator('.detail-head img.photo')).toBeVisible();

  await page.goto('./settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const json = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  expect(json.photos).toHaveLength(1);
  expect(json.photos[0].type).toBe('image/webp');
  expect(json.photos[0].credit).toBe(CREDIT);
});

test('any perfume can get a photo while it is added, even one no catalogue knows', async ({ page }) => {
  await page.goto('./shelf/new');
  await page.getByLabel('Name').fill('My Own Blend');
  await page.getByLabel('House').fill('Kitchen Lab');
  const slot = page.locator('.photo-slot');
  await expect(slot).toContainText('any perfume can have a photo');
  await slot.getByRole('button', { name: 'Add a photo' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('No photos found for that.')).toBeVisible(); // it looked first
  await dialog.getByLabel('Photo file').setInputFiles({ name: 'mine.png', mimeType: 'image/png', buffer: bottlePng() });
  await dialog.getByRole('button', { name: 'Save photo' }).click();
  await expect(dialog).toBeHidden();
  await expect(slot).toContainText('Photo ready');
  await expect(slot).toContainText('Background removed. Your own photo.');
  await expect(slot.locator('img')).toBeVisible();
  await page.getByRole('button', { name: 'Add to shelf' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My Own Blend' })).toBeVisible();
  await expect(page.locator('.detail-head img.photo')).toBeVisible();

  // and it can be changed from the edit form
  await page.getByRole('link', { name: 'Edit' }).click();
  const editSlot = page.locator('.photo-slot');
  await expect(editSlot).toContainText('Your own photo.');
  await editSlot.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed')).toBeVisible();
  await expect(editSlot).toContainText('No photo yet.');
});
