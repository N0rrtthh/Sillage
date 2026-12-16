import { expect, test } from './fixtures';
import { watchErrors } from './helpers';

test.use({ reducedMotion: 'no-preference' });

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = watchErrors(page);
});
test.afterEach(() => {
  expect(errors, 'browser console errors').toEqual([]);
});

test('the launch screen plays, then gets out of the way', async ({ page }) => {
  // don't wait for "load": on a busy machine that can outlast the splash
  await page.goto('./', { waitUntil: 'commit' });
  const splash = page.locator('#splash');
  await expect(splash).toBeVisible();
  await expect(splash.getByText('Your scent, every day')).toBeAttached();
  await expect(splash).toHaveCount(0, { timeout: 5000 }); // removed once the shelf has loaded
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // a reload in the same session shows it only briefly
  await page.reload();
  const t0 = Date.now();
  await expect(page.locator('#splash')).toHaveCount(0, { timeout: 5000 });
  expect(Date.now() - t0).toBeLessThan(2500);
});

test('screens animate in', async ({ page }) => {
  await page.goto('./settings');
  await expect(page.locator('#splash')).toHaveCount(0, { timeout: 5000 });
  const anim = await page.locator('.page').evaluate((el) => getComputedStyle(el).animationName);
  expect(anim).toBe('page-in');
});

test('the theme can be switched, is remembered, and can follow the system again', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./settings');
  await expect(page.locator('#splash')).toHaveCount(0, { timeout: 5000 });
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await bg();

  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(bg).not.toBe(light);
  await expect(page.getByText('Always dark.')).toBeVisible();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark'); // set before first paint
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#160c11');

  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'System' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
  await expect(page.getByText('Following your device, which is in light mode now.')).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.getByText('Following your device, which is in dark mode now.')).toBeVisible();
});

test('the quick toggle flips the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./');
  await expect(page.locator('#splash')).toHaveCount(0, { timeout: 5000 });
  await page.getByRole('button', { name: 'Switch to dark theme' }).locator('visible=true').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Switch to light theme' }).locator('visible=true')).toBeVisible();
});
