// Renders the PWA icons from public/favicon.svg with the locally installed Chrome.
// Run: node scripts/make-icons.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const svg = readFileSync(join(root, 'public', 'favicon.svg'), 'utf8');
const targets = [
  { file: 'icon-192.png', size: 192, pad: 0, radius: true },
  { file: 'icon-512.png', size: 512, pad: 0, radius: true },
  { file: 'apple-touch-icon.png', size: 180, pad: 0, radius: false },
  // maskable: full-bleed background, artwork inside the 80% safe zone
  { file: 'icon-maskable-512.png', size: 512, pad: 0.12, radius: false },
];

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const t of targets) {
  const inner = Math.round(t.size * (1 - 2 * t.pad));
  const art = t.radius ? svg : svg.replace('rx="14"', 'rx="0"');
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(
    `<html><body style="margin:0;background:${t.pad ? '#6b1d35' : 'transparent'};display:grid;place-items:center;width:${t.size}px;height:${t.size}px">
      <div style="width:${inner}px;height:${inner}px">${art.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`,
  );
  await page.screenshot({ path: join(root, 'public', t.file), omitBackground: t.radius });
  console.log('wrote', t.file);
}
await browser.close();
