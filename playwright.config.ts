import { defineConfig, devices } from '@playwright/test';

// E2E_BASE=/Sillage/ runs the suite against a build made for a GitHub Pages subpath
// (see scripts/e2e-pages.mjs). Tests navigate with relative paths so they work under either.
const base = process.env.E2E_BASE ?? '/';
const port = base === '/' ? 4173 : 4175;
const origin = `http://localhost:${port}`;

// Uses the locally installed Chrome (no browser download). Runs against the
// production build so the service worker and offline mode are real.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: origin + base,
    channel: 'chrome',
    trace: 'retain-on-failure',
    // animations off for the functional suite; e2e/motion.spec.ts turns them back on
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1280, height: 860 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
  webServer: {
    command: base === '/' ? 'npm run preview' : `npx vite preview --port ${port} --strictPort --bypass-lock`,
    url: origin + base,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
