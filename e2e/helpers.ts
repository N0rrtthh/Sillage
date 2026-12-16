import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/** Fails the test on any uncaught page error or console error. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

export function localDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

interface Seed {
  name: string;
  house: string;
  family?: string | null;
  seasons?: string[];
  occasions?: string[];
  notes?: string[];
  rating?: number | null;
  wishlist?: boolean;
  owned?: boolean;
  wornDaysAgo?: number[];
}

/** Builds a valid Sillage export file. */
export function backup(seeds: Seed[]) {
  const t = new Date().toISOString();
  const meta = () => ({ id: randomUUID(), created_at: t, updated_at: t, deleted_at: null });
  const fragrances = seeds.map((s) => ({
    ...meta(),
    name: s.name,
    house: s.house,
    concentration: 'edp',
    family: s.family ?? null,
    notes_top: [],
    notes_heart: [],
    notes_base: s.notes ?? [],
    seasons: s.seasons ?? [],
    occasions: s.occasions ?? [],
    rating: s.rating ?? null,
    wishlist: s.wishlist ?? false,
    personal_notes: '',
    release_year: null,
  }));
  const holdings = seeds.flatMap((s, i) =>
    s.owned === false || s.wishlist
      ? []
      : [
          {
            ...meta(),
            fragrance_id: fragrances[i]!.id,
            format: 'bottle',
            size_ml: 100,
            acquired_on: '2025-01-01',
            acquired_how: 'bought',
            price: null,
            currency: null,
            source: '',
            released_on: null,
            released_how: null,
            notes: '',
          },
        ],
  );
  const wears = seeds.flatMap((s, i) =>
    (s.wornDaysAgo ?? []).map((d) => ({
      ...meta(),
      fragrance_id: fragrances[i]!.id,
      worn_on: localDate(-d),
      occasion: null,
      rating: null,
      note: '',
    })),
  );
  return { app: 'sillage', version: 1, exported_at: t, fragrances, holdings, wears, relations: [] };
}

export async function importBackup(page: Page, data: unknown) {
  await page.goto('./settings');
  await page
    .locator('#import-file')
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await expect(page.getByText(/^Imported \d+ fragrances/)).toBeVisible();
}

export const COLLECTION: Seed[] = [
  {
    name: 'Terre d’Hermès',
    house: 'Hermès',
    family: 'woody',
    seasons: ['autumn', 'winter'],
    notes: ['vetiver', 'cedar'],
    rating: 5,
    wornDaysAgo: [1, 9],
  },
  { name: 'Néroli Portofino', house: 'Tom Ford', family: 'citrus', seasons: ['summer'], notes: ['neroli'], rating: 4, wornDaysAgo: [40] },
  { name: 'Shalimar', house: 'Guerlain', family: 'amber', seasons: ['winter'], notes: ['vanilla', 'iris'], rating: 4 },
  { name: 'Aqua Allegoria', house: 'Guerlain', family: 'fresh', seasons: ['spring', 'summer'], rating: 3, wornDaysAgo: [120] },
  { name: 'Encre Noire', house: 'Lalique', family: 'woody', seasons: ['autumn', 'winter'], notes: ['vetiver'], rating: 4 },
  { name: 'Wishful Vetiver', house: 'Maison Test', family: 'woody', notes: ['vetiver'], wishlist: true },
];

/** Fails if the page scrolls sideways (the mobile layout rule). */
export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page is wider than the viewport').toBeLessThanOrEqual(0);
}
