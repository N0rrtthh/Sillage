// Captures every screen with sample data, phone and desktop, light and dark.
// Needs `npm run preview` running. Output: docs/screenshots/.
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'docs', 'screenshots');
mkdirSync(out, { recursive: true });
const base = 'http://localhost:4173';

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() - offset);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const t = new Date().toISOString();
const meta = () => ({ id: randomUUID(), created_at: t, updated_at: t, deleted_at: null });
const F = (name, house, family, concentration, seasons, notes, rating, extra = {}) => ({
  ...meta(),
  name,
  house,
  concentration,
  family,
  notes_top: notes[0] ?? [],
  notes_heart: notes[1] ?? [],
  notes_base: notes[2] ?? [],
  seasons,
  occasions: extra.occasions ?? [],
  rating,
  wishlist: extra.wishlist ?? false,
  personal_notes: extra.personal_notes ?? '',
  release_year: extra.year ?? null,
});
const fr = [
  F(
    'Terre d’Hermès',
    'Hermès',
    'woody',
    'edt',
    ['autumn', 'winter'],
    [
      ['orange', 'grapefruit'],
      ['pepper', 'geranium'],
      ['vetiver', 'cedar', 'benzoin'],
    ],
    5,
    { year: 2006, occasions: ['work', 'daily'], personal_notes: 'Signature scent. Two sprays last all day.' },
  ),
  F('Shalimar', 'Guerlain', 'amber', 'edp', ['winter'], [['bergamot'], ['iris', 'rose'], ['vanilla', 'tonka']], 4, {
    occasions: ['evening', 'date'],
  }),
  F('Néroli Portofino', 'Tom Ford', 'citrus', 'edp', ['summer'], [['neroli', 'bergamot'], ['orange blossom'], ['amber']], 4),
  F('Encre Noire', 'Lalique', 'woody', 'edt', ['autumn', 'winter'], [[], ['cypress'], ['vetiver', 'musk']], 4),
  F(
    'Portrait of a Lady',
    'Frédéric Malle',
    'floral',
    'extrait',
    ['autumn', 'winter'],
    [['raspberry'], ['rose'], ['patchouli', 'incense']],
    5,
    { occasions: ['evening'] },
  ),
  F('Acqua di Parma Colonia', 'Acqua di Parma', 'citrus', 'edc', ['spring', 'summer'], [['lemon'], ['lavender'], ['vetiver']], 3),
  F('Baccarat Rouge 540', 'Maison Francis Kurkdjian', 'amber', 'extrait', [], [['saffron'], ['jasmine'], ['ambergris', 'cedar']], null, {
    wishlist: true,
  }),
  F('Sycomore', 'Chanel', 'woody', 'edp', ['autumn'], [[], [], ['vetiver', 'sandalwood']], null, { wishlist: true }),
];
const hold = (f, extra = {}) => ({
  ...meta(),
  fragrance_id: f.id,
  format: 'bottle',
  size_ml: 100,
  acquired_on: '2024-03-02',
  acquired_how: 'bought',
  price: 120,
  currency: 'EUR',
  source: 'Boutique',
  released_on: null,
  released_how: null,
  notes: '',
  ...extra,
});
const holdings = [
  hold(fr[0]),
  hold(fr[0], { size_ml: 50, acquired_on: '2019-05-01', released_on: '2023-11-20', released_how: 'finished', price: 75 }),
  hold(fr[1], { format: 'decant', size_ml: 10, acquired_how: 'swap', price: null, currency: null, source: 'Swap group' }),
  hold(fr[2], { acquired_how: 'gift', price: null, currency: null, source: '' }),
  hold(fr[3]),
  hold(fr[4], { size_ml: 50 }),
  hold(fr[5], { format: 'sample', size_ml: 2, acquired_how: 'free_sample', price: null, currency: null }),
];
const W = (f, d, occasion = null, note = '', rating = null) => ({ ...meta(), fragrance_id: f.id, worn_on: day(d), occasion, rating, note });
const wears = [
  W(fr[0], 1, 'work'),
  W(fr[3], 3, 'daily'),
  W(fr[0], 6, 'work', 'Rainy day, perfect'),
  W(fr[1], 9, 'evening', 'Dinner out', 5),
  W(fr[4], 15, 'date', '', 5),
  W(fr[0], 20),
  W(fr[2], 70),
  W(fr[3], 36),
];
const backup = { app: 'sillage', version: 1, exported_at: t, fragrances: fr, holdings, wears, relations: [] };

const browser = await chromium.launch({ channel: 'chrome' });
for (const [label, opts] of [
  ['phone', { ...devices['Pixel 7'] }],
  ['desktop', { viewport: { width: 1280, height: 860 } }],
]) {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ ...opts, colorScheme: scheme, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('pageerror', e.message));
    await page.goto(`${base}/settings`);
    await page
      .locator('#import-file')
      .setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await page.getByText(/^Imported/).waitFor();
    const shots = [
      ['today', '/'],
      ['shelf', '/shelf'],
      ['detail', null],
      ['form', '/shelf/new'],
      ['spin', '/spin'],
      ['journal', '/journal'],
      ['settings', '/settings'],
    ];
    for (const [name, path] of shots) {
      if (path) await page.goto(base + path);
      else {
        // ids are regenerated on import, so open the detail page from the shelf
        await page.goto(`${base}/shelf`);
        await page.getByRole('link', { name: /Terre d’Hermès/ }).click();
      }
      await page.locator('main h1').first().waitFor();
      await page.waitForTimeout(250);
      await page.screenshot({ path: join(out, `${label}-${scheme}-${name}.png`), fullPage: label === 'phone' && name === 'detail' });
    }
    await ctx.close();
  }
}
await browser.close();
console.log('saved to', out);
