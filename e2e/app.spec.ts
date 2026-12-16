import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { COLLECTION, backup, expectNoHorizontalScroll, importBackup, watchErrors } from './helpers';

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = watchErrors(page);
});
test.afterEach(() => {
  expect(errors, 'browser console errors').toEqual([]);
});

const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click();

test('adds a fragrance with a bottle, and it survives a reload', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('link', { name: 'Add a fragrance' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Bleu de Test');
  await page.getByLabel('House', { exact: true }).fill('Maison Démo');
  await page.getByLabel('Family').selectOption('aromatic');
  await page.getByLabel('Top').fill('grapefruit, mint,');
  await page.getByRole('button', { name: 'Winter' }).click();
  await page.getByRole('radio', { name: '4 stars' }).click();
  await page.getByLabel('Size (ml)').fill('100');
  await page.getByLabel('Price').fill('89.50');
  await page.getByLabel('Currency').fill('eur');
  await page.getByRole('button', { name: 'Add to shelf' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Bleu de Test' })).toBeVisible();
  await expect(page.getByText('In collection')).toBeVisible();
  await expect(page.getByText('grapefruit')).toBeVisible();
  await expect(page.getByText('Full bottle, 100 ml')).toBeVisible();
  await expect(page.getByText(/€89\.50|89\.50/)).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Bleu de Test' })).toBeVisible();
  await nav(page, 'Shelf');
  await expect(page.getByRole('link', { name: /Bleu de Test/ })).toBeVisible();
});

test('validates the form and focuses the first problem', async ({ page }) => {
  await page.goto('./shelf/new');
  await page.getByRole('button', { name: 'Add to shelf' }).click();
  await expect(page.getByText('Name is required')).toBeVisible();
  await expect(page.getByText('House is required')).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await page.getByLabel('Name', { exact: true }).fill('X');
  await page.getByLabel('House', { exact: true }).fill('Y');
  await page.getByLabel('Price').fill('abc');
  await page.getByRole('button', { name: 'Add to shelf' }).click();
  await expect(page.getByText('Price must be a number')).toBeVisible();
  await expect(page).toHaveURL(/\/shelf\/new$/);
});

test('imports a backup, then searches, filters and sorts the shelf', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  await nav(page, 'Shelf');
  await expect(page.getByText('5 fragrances')).toBeVisible();
  await page.getByPlaceholder('Search name, house, notes').fill('guerlain');
  await expect(page.getByText('2 fragrances')).toBeVisible();
  await page.getByPlaceholder('Search name, house, notes').fill('vetiver');
  await expect(page.getByText('2 fragrances')).toBeVisible(); // Terre, Encre (wishlist hidden in Collection)
  await page.getByRole('button', { name: /^All/ }).click();
  await expect(page.getByText('3 fragrances')).toBeVisible();
  await page.getByPlaceholder('Search name, house, notes').fill('');
  await page.getByRole('button', { name: /^Collection/ }).click();
  await page.getByLabel('Season').selectOption('summer');
  await expect(page.getByText('2 fragrances')).toBeVisible();
  await page.getByLabel('Season').selectOption('any');
  await page.getByLabel('Sort by').selectOption('most_worn');
  await expect(page.locator('.list .title').first()).toHaveText('Terre d’Hermès');
  await page.getByLabel('Sort by').selectOption('least_recent');
  // never-worn first
  await expect(page.locator('.list .title').first()).toHaveText(/Encre Noire|Shalimar/);
  // filters live in the URL, so back navigation keeps them
  await page.locator('.list a').first().click();
  await page.goBack();
  await expect(page.getByLabel('Sort by')).toHaveValue('least_recent');
});

test('links related fragrances and shows the inverse on the other side', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  await nav(page, 'Shelf');
  await page.getByRole('link', { name: /Encre Noire/ }).click();
  await page.getByRole('button', { name: 'Link' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Dupe of' }).click();
  await dialog.getByPlaceholder('Search your fragrances').fill('terre');
  await dialog.getByRole('button', { name: /Terre d’Hermès/ }).click();
  await dialog.getByLabel('Note').fill('cheaper, smokier');
  await dialog.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(page.locator('main .list').getByText('Dupe of')).toBeVisible();
  await page.getByRole('link', { name: /Terre d’Hermès/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Terre d’Hermès' })).toBeVisible();
  await expect(page.getByText('Has dupe')).toBeVisible();
  await expect(page.locator('main .list').getByText('cheaper, smokier')).toBeVisible();
  // remove and undo
  await page.getByRole('button', { name: 'Remove link to Encre Noire' }).click();
  await expect(page.getByText('Has dupe')).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Has dupe')).toBeVisible();
});

test('records ownership history: finished, then bought again', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  await nav(page, 'Shelf');
  await page.getByRole('link', { name: /Shalimar/ }).click();
  await page.getByRole('button', { name: 'Finished, sold…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Sold' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Previously owned')).toBeVisible();
  await expect(page.getByText('Sold', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await dialog.getByLabel('What it is').selectOption('decant');
  await dialog.getByLabel('Size (ml)').fill('10');
  await dialog.getByLabel('How you got it').selectOption('swap');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('In collection')).toBeVisible();
  await expect(page.locator('.timeline').getByText('Decant, 10 ml')).toBeVisible();
  await expect(page.getByText('Full bottle, 100 ml')).toBeVisible();

  await page.reload();
  await expect(page.locator('.timeline li')).toHaveCount(2);
});

test('Today suggests from the collection, logs a wear, and undo removes it', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  await nav(page, 'Today');
  const hero = page.getByRole('article', { name: 'Top suggestion' });
  await expect(hero).toBeVisible();
  const name = await hero.getByRole('heading', { level: 2 }).textContent();
  expect(COLLECTION.map((c) => c.name)).toContain(name);
  expect(name).not.toBe('Wishful Vetiver'); // wishlist items are never suggested to wear
  expect(name).not.toBe('Terre d’Hermès'); // worn yesterday
  await hero.getByRole('button', { name: 'Wear today' }).click();
  await expect(hero.getByText('Worn today', { exact: true })).toBeVisible();
  // undo from the toast takes the wear back
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(hero.getByRole('button', { name: 'Wear today' })).toBeVisible();
  await hero.getByRole('button', { name: 'Wear today' }).click();
  await nav(page, 'Journal');
  await expect(page.locator('.month').first().getByText(name!)).toBeVisible();
  await nav(page, 'Today');
  await expect(page.getByText('From your wishlist')).toBeVisible();
  await expect(page.getByText(/Shares vetiver/)).toBeVisible();
});

test('suggestions stay stable within the day and "Suggest others" changes them', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  await nav(page, 'Today');
  const hero = page.getByRole('article', { name: 'Top suggestion' }).getByRole('heading', { level: 2 });
  const first = await hero.textContent();
  await page.reload();
  await expect(hero).toHaveText(first!);
  await page.getByRole('button', { name: 'Suggest others' }).click();
  await expect(hero).not.toHaveText(first!);
});

test('roulette spins, a re-spin moves on, and "Wear it" logs the wear', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  await nav(page, 'Roulette');
  await page.getByLabel('Season').selectOption('any');
  await page.getByLabel('Skip anything worn in the last').selectOption('0');
  await expect(page.getByText('5 in the draw')).toBeVisible();
  await page.getByRole('button', { name: 'Spin', exact: true }).click();
  const result = page.locator('[aria-live="polite"] article h2');
  await expect(result).toBeVisible({ timeout: 5000 });
  const firstPick = await result.textContent();
  await page.getByRole('button', { name: 'Not today, spin again' }).click();
  await expect(result).toBeVisible({ timeout: 5000 });
  await expect(result).not.toHaveText(firstPick!);
  const picked = await result.textContent();
  await page.getByRole('button', { name: 'Wear it' }).click();
  await expect(page.getByText(`Wearing ${picked} today`)).toBeVisible();
  // the odds list is transparent and sums to about 100%
  await page.getByText('See the odds').click();
  const pcts = await page.locator('.odds .pct').allTextContents();
  const total = pcts.reduce((s, p) => s + parseFloat(p), 0);
  expect(total).toBeGreaterThan(97);
  expect(total).toBeLessThan(103);
});

test('deletes a fragrance with its wears, and undo restores it', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  await nav(page, 'Shelf');
  await page.getByRole('link', { name: /Terre d’Hermès/ }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(/\/shelf$/);
  await expect(page.getByRole('link', { name: /Terre d’Hermès/ })).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('link', { name: /Terre d’Hermès/ })).toBeVisible();
  await nav(page, 'Journal');
  await expect(page.locator('.month').getByText('Terre d’Hermès')).toHaveCount(2);
});

test('logs, edits and deletes a wear in the journal', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  await nav(page, 'Journal');
  await page.getByRole('button', { name: 'Log a wear' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Choose a fragrance')).toBeVisible();
  await dialog.getByPlaceholder('Search your fragrances').fill('shal');
  await dialog.getByRole('button', { name: /Shalimar/ }).click();
  await dialog.getByRole('button', { name: 'Evening' }).click();
  await dialog.getByLabel('Note').fill('Opera night');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Shalimar/).first()).toBeVisible();
  await page.getByRole('button', { name: /Shalimar.*Opera night/ }).click();
  await dialog.getByLabel('Note').fill('Opera night, lasted 10 hours');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('main .list').getByText(/lasted 10 hours/)).toBeVisible();
  await page.getByRole('button', { name: /lasted 10 hours/ }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('main .list').getByText(/lasted 10 hours/)).toBeHidden();
});

test('exports a backup that imports back', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^sillage-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8')));
  expect(data.fragrances).toHaveLength(6);
  expect(data.wears).toHaveLength(4);
  await page.locator('#import-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"nope":1}') });
  await expect(page.getByText('That file isn’t a Sillage backup, or it’s damaged. Nothing was imported.')).toBeVisible();
});

test('works offline after the first visit', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.active?.state;
  });
  await page.reload(); // now controlled by the service worker
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('./shelf/new'); // deep link served from cache
  await page.getByLabel('Name', { exact: true }).fill('Offline Oud');
  await page.getByLabel('House', { exact: true }).fill('Nowhere');
  await page.getByRole('button', { name: 'Add to shelf' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Offline Oud' })).toBeVisible();
  await context.setOffline(false);
});

test('no screen scrolls sideways', async ({ page }) => {
  await importBackup(page, backup(COLLECTION));
  for (const path of ['./', './shelf', './spin', './journal', './settings', './shelf/new']) {
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
  await page.goto('./shelf');
  await page.locator('.list a').first().click();
  await expect(page.locator('main h1')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('the remaining controls: wishlist, rating, reopen and edit ownership, hemisphere, occasion, erase', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await importBackup(page, backup(COLLECTION));

  // wishlist toggle on a fragrance you don't own
  await page.goto('./shelf?status=wishlist');
  await page.getByRole('link', { name: /Wishful Vetiver/ }).click();
  await page.getByRole('button', { name: 'Remove from wishlist' }).click();
  await expect(page.getByText('Not owned')).toBeVisible();
  await page.getByRole('button', { name: 'Add to wishlist' }).click();
  await expect(page.getByText('Wishlist', { exact: true }).first()).toBeVisible();

  // rate from the detail page; persists
  await page.getByRole('radio', { name: '2 stars' }).click();
  await page.reload();
  await expect(page.getByRole('radio', { name: '2 stars' })).toHaveAttribute('aria-checked', 'true');

  // close, reopen and edit an ownership entry
  await page.goto('./shelf');
  await page.getByRole('link', { name: /Shalimar/ }).click();
  await page.getByRole('button', { name: 'Finished, sold…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Previously owned')).toBeVisible();
  await page.getByRole('button', { name: 'I have it again' }).click();
  await expect(page.getByText('In collection')).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await page.getByRole('dialog').getByLabel('Where from').fill('Paris boutique');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.timeline').getByText(/Paris boutique/)).toBeVisible();

  // hemisphere flips the season everywhere
  await page.goto('./settings');
  const month = new Date().getMonth() + 1;
  const north = month >= 3 && month <= 5 ? 'Spring' : month >= 6 && month <= 8 ? 'Summer' : month >= 9 && month <= 11 ? 'Autumn' : 'Winter';
  const south = { Spring: 'Autumn', Summer: 'Winter', Autumn: 'Spring', Winter: 'Summer' }[north];
  await page.getByRole('button', { name: 'Southern' }).click();
  await page.goto('./');
  await expect(page.locator('.dateline')).toContainText(south!);
  await page.goto('./settings');
  await page.getByRole('button', { name: 'Northern' }).click();
  await page.goto('./');
  await expect(page.locator('.dateline')).toContainText(north);

  // occasion choice is remembered and shared with roulette
  await page.getByRole('button', { name: 'Evening' }).click();
  await expect(page.getByRole('button', { name: 'Evening' })).toHaveAttribute('aria-pressed', 'true');
  await page.goto('./spin');
  await expect(page.getByRole('button', { name: 'Evening' })).toHaveAttribute('aria-pressed', 'true');

  // erase this device
  await page.goto('./settings');
  await page.getByRole('button', { name: 'Erase this device' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Erase' }).click();
  await expect(page.getByText('This device is now empty')).toBeVisible();
  await page.goto('./shelf');
  await expect(page.getByRole('heading', { name: 'No fragrances yet' })).toBeVisible();

  // a local-only build never downloads the cloud client
  expect(requests.filter((u) => /supabase/.test(u))).toEqual([]);
});

test('suggestions follow the time on the device: day picks, then night picks', async ({ page }) => {
  const shelf = backup([
    { name: 'Office Citrus', house: 'Day House', family: 'citrus', occasions: ['work', 'daily'] },
    { name: 'Midnight Amber', house: 'Night House', family: 'amber', occasions: ['evening', 'date'] },
  ]);
  const hero = page.getByRole('article', { name: 'Top suggestion' });

  const morning = new Date();
  morning.setHours(10, 0, 0, 0);
  await page.clock.setFixedTime(morning);
  await importBackup(page, shelf);
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today, wear');
  await expect(page.locator('.dateline')).toContainText('Daytime');
  await expect(hero.getByRole('heading', { level: 2 })).toHaveText('Office Citrus');
  await expect(hero).toContainText('Easy to wear by day');

  // the same day, after 18:00: the morning's picks give way to night ones
  const evening = new Date(morning);
  evening.setHours(21, 0, 0, 0);
  await page.clock.setFixedTime(evening);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tonight, wear');
  await expect(page.locator('.dateline')).toContainText('Night');
  await expect(hero.getByRole('heading', { level: 2 })).toHaveText('Midnight Amber');
  await expect(hero).toContainText('Made for the evening');
});
